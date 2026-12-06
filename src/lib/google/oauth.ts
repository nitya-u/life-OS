import "server-only";
import { google } from "googleapis";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { adminClient } from "../supabase/admin";
import { decryptSecret, encryptSecret } from "../crypto";
import { env } from "../env";

// Asked for once, up front, so later features never need a reconnect (Nitya, 6 Dec):
// mail (read, label, draft, send, send-as aliases), full calendar, Drive and the
// Docs/Sheets/Slides editors, contacts and Google Tasks. Most are Google "restricted"
// scopes; the app runs unverified for personal use: see docs/SETUP.md.
export const GOOGLE_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/gmail.settings.basic",
  "https://www.googleapis.com/auth/calendar",
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/documents",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/presentations",
  "https://www.googleapis.com/auth/contacts",
  "https://www.googleapis.com/auth/tasks",
];

export function oauthClient() {
  return new google.auth.OAuth2(
    env.googleClientId(),
    env.googleClientSecret(),
    `${env.appBaseUrl()}/api/google/callback`,
  );
}

/** Signed, short-lived state so the callback knows which business the account belongs to. */
export function signState(payload: { businessId: string | null }): string {
  const body = Buffer.from(
    JSON.stringify({ ...payload, n: randomBytes(8).toString("hex"), exp: Date.now() + 10 * 60_000 }),
  ).toString("base64url");
  const sig = createHmac("sha256", env.tokenEncryptionKey()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyState(state: string): { businessId: string | null } {
  const [body, sig] = state.split(".");
  const expected = createHmac("sha256", env.tokenEncryptionKey()).update(body ?? "").digest("base64url");
  if (!sig || sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    throw new Error("Bad OAuth state");
  }
  const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  if (data.exp < Date.now()) throw new Error("OAuth state expired");
  return { businessId: data.businessId ?? null };
}

export function consentUrl(businessId: string | null, loginHint?: string) {
  return oauthClient().generateAuthUrl({
    access_type: "offline",
    prompt: "consent", // always return a refresh token, even on reconnect
    include_granted_scopes: true,
    scope: GOOGLE_SCOPES,
    state: signState({ businessId }),
    login_hint: loginHint,
  });
}

/** Exchanges the code, stores the account and its encrypted refresh token. Returns the account id. */
export async function completeConnection(code: string, businessId: string | null): Promise<string> {
  const client = oauthClient();
  const { tokens } = await client.getToken(code);
  if (!tokens.refresh_token) throw new Error("Google did not return a refresh token");
  client.setCredentials(tokens);
  const { data: me } = await google.oauth2({ version: "v2", auth: client }).userinfo.get();
  if (!me.email) throw new Error("Could not read the Google account's email");

  const db = adminClient();
  const { data: acct, error } = await db
    .from("connected_accounts")
    .upsert(
      {
        provider: "google",
        external_account_id: me.email.toLowerCase(),
        display_name: me.name ?? me.email,
        business_id: businessId,
        scopes: (tokens.scope ?? "").split(" ").filter(Boolean),
        status: "active",
        last_error: null,
      },
      { onConflict: "provider,external_account_id" },
    )
    .select("id")
    .single();
  if (error) throw error;

  const { error: tokErr } = await db.from("account_tokens").upsert({
    account_id: acct.id,
    refresh_token_enc: encryptSecret(tokens.refresh_token),
    access_token_enc: tokens.access_token ? encryptSecret(tokens.access_token) : null,
    access_token_expires_at: tokens.expiry_date ? new Date(tokens.expiry_date).toISOString() : null,
    updated_at: new Date().toISOString(),
  });
  if (tokErr) throw tokErr;
  return acct.id;
}

/** An authorised OAuth2 client for one connected Google account. */
export async function clientForAccount(accountId: string) {
  const db = adminClient();
  const { data, error } = await db
    .from("account_tokens")
    .select("refresh_token_enc, access_token_enc, access_token_expires_at")
    .eq("account_id", accountId)
    .single();
  if (error || !data) throw new Error(`No tokens for account ${accountId}`);
  const client = oauthClient();
  client.setCredentials({
    refresh_token: decryptSecret(data.refresh_token_enc),
    access_token: data.access_token_enc ? decryptSecret(data.access_token_enc) : undefined,
    expiry_date: data.access_token_expires_at ? new Date(data.access_token_expires_at).getTime() : undefined,
  });
  client.on("tokens", (t) => {
    if (!t.access_token) return;
    void db
      .from("account_tokens")
      .update({
        access_token_enc: encryptSecret(t.access_token),
        access_token_expires_at: t.expiry_date ? new Date(t.expiry_date).toISOString() : null,
        updated_at: new Date().toISOString(),
      })
      .eq("account_id", accountId);
  });
  return client;
}

/** True when Google has revoked or expired the grant (user must reconnect). */
export function isAuthRevoked(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message ?? err);
  return /invalid_grant|unauthorized_client|Token has been expired or revoked/i.test(msg);
}
