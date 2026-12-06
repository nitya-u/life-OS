import "server-only";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { adminClient } from "../supabase/admin";
import { env } from "../env";
import { safeEqual } from "../connectors/store";

/**
 * A minimal OAuth 2.1 authorization server for the Claude app's custom connector:
 * dynamic client registration, authorization code + PKCE (S256), refresh tokens.
 * Only the owner (OWNER_EMAIL, signed in to Haven) can approve. Tokens are stored as hashes.
 */

export const ACCESS_TTL_S = 3600;
const REFRESH_TTL_S = 90 * 86400;
const CODE_TTL_S = 300;

export const sha256 = (s: string) => createHash("sha256").update(s).digest("base64url");
const token = () => randomBytes(32).toString("base64url");

export function issuer() {
  return env.appBaseUrl();
}
export function resourceUrl() {
  return `${env.appBaseUrl()}/api/mcp`;
}

export function authServerMetadata() {
  const base = issuer();
  return {
    issuer: base,
    authorization_endpoint: `${base}/api/mcp/oauth/authorize`,
    token_endpoint: `${base}/api/mcp/oauth/token`,
    registration_endpoint: `${base}/api/mcp/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: ["haven"],
  };
}

export function protectedResourceMetadata() {
  return { resource: resourceUrl(), authorization_servers: [issuer()], scopes_supported: ["haven"], resource_name: "Haven" };
}

export function isAllowedRedirect(uri: string): boolean {
  try {
    const u = new URL(uri);
    return u.protocol === "https:" || (u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname));
  } catch {
    return false;
  }
}

export async function registerClient(body: { client_name?: string; redirect_uris?: string[] }) {
  const uris = (body.redirect_uris ?? []).filter(isAllowedRedirect);
  if (!uris.length) throw new Error("redirect_uris must contain at least one https URL");
  const client_id = `haven_${token().slice(0, 24)}`;
  const { error } = await adminClient().from("mcp_clients").insert({ client_id, client_name: body.client_name?.slice(0, 100) ?? null, redirect_uris: uris });
  if (error) throw new Error(error.message);
  return { client_id, client_name: body.client_name, redirect_uris: uris, token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
}

export async function getClient(clientId: string) {
  const { data } = await adminClient().from("mcp_clients").select("client_id, client_name, redirect_uris").eq("client_id", clientId).maybeSingle();
  return data;
}

/** HMAC over the authorize parameters so the consent form can't be replayed with other values. */
export function consentSignature(params: Record<string, string>): string {
  const canon = Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join("&");
  return createHmac("sha256", env.tokenEncryptionKey()).update(`mcp-consent|${canon}`).digest("base64url");
}

export function checkConsentSignature(params: Record<string, string>, sig: string) {
  return safeEqual(consentSignature(params), sig);
}

export async function createCode(p: { client_id: string; redirect_uri: string; code_challenge: string; scope?: string | null }) {
  const code = token();
  const { error } = await adminClient().from("mcp_auth_codes").insert({
    code_hash: sha256(code),
    client_id: p.client_id,
    redirect_uri: p.redirect_uri,
    code_challenge: p.code_challenge,
    scope: p.scope ?? "haven",
    expires_at: new Date(Date.now() + CODE_TTL_S * 1000).toISOString(),
  });
  if (error) throw new Error(error.message);
  return code;
}

async function issueTokens(clientId: string) {
  const db = adminClient();
  const access = token();
  const refresh = token();
  const now = Date.now();
  const { error } = await db.from("mcp_tokens").insert([
    { token_hash: sha256(access), kind: "access", client_id: clientId, expires_at: new Date(now + ACCESS_TTL_S * 1000).toISOString() },
    { token_hash: sha256(refresh), kind: "refresh", client_id: clientId, expires_at: new Date(now + REFRESH_TTL_S * 1000).toISOString() },
  ]);
  if (error) throw new Error(error.message);
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_S, refresh_token: refresh, scope: "haven" };
}

export class OAuthError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

export async function exchangeCode(p: { code: string; client_id: string; redirect_uri: string; code_verifier: string }) {
  const db = adminClient();
  const { data: row } = await db.from("mcp_auth_codes").select("*").eq("code_hash", sha256(p.code)).maybeSingle();
  if (!row || row.used || new Date(row.expires_at).getTime() < Date.now()) throw new OAuthError("invalid_grant", "Code expired or already used");
  await db.from("mcp_auth_codes").update({ used: true }).eq("code_hash", row.code_hash);
  if (row.client_id !== p.client_id || row.redirect_uri !== p.redirect_uri) throw new OAuthError("invalid_grant", "Client or redirect mismatch");
  if (!safeEqual(sha256(p.code_verifier), row.code_challenge)) throw new OAuthError("invalid_grant", "PKCE check failed");
  return issueTokens(row.client_id);
}

export async function refresh(p: { refresh_token: string; client_id?: string }) {
  const db = adminClient();
  const { data: row } = await db.from("mcp_tokens").select("*").eq("token_hash", sha256(p.refresh_token)).eq("kind", "refresh").maybeSingle();
  if (!row || row.revoked || new Date(row.expires_at).getTime() < Date.now()) throw new OAuthError("invalid_grant", "Refresh token expired");
  if (p.client_id && p.client_id !== row.client_id) throw new OAuthError("invalid_grant", "Client mismatch");
  await db.from("mcp_tokens").update({ revoked: true }).eq("token_hash", row.token_hash); // rotate
  return issueTokens(row.client_id);
}

/** Validates a Bearer access token for /api/mcp. */
export async function verifyAccessToken(header: string | null): Promise<boolean> {
  const m = header?.match(/^Bearer\s+(.+)$/i);
  if (!m) return false;
  const { data } = await adminClient().from("mcp_tokens").select("expires_at, revoked").eq("token_hash", sha256(m[1].trim())).eq("kind", "access").maybeSingle();
  return !!data && !data.revoked && new Date(data.expires_at).getTime() > Date.now();
}
