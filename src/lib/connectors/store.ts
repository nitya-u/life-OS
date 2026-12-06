import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { adminClient } from "../supabase/admin";
import { decryptSecret, encryptSecret } from "../crypto";

/** Small JSON state per connector (webhook ids, cursors, Notion database ids). */
export async function getState<T>(key: string): Promise<T | null> {
  const { data } = await adminClient().from("connector_state").select("value").eq("key", key).maybeSingle();
  return (data?.value as T) ?? null;
}

export async function setState(key: string, value: unknown): Promise<void> {
  const { error } = await adminClient()
    .from("connector_state")
    .upsert({ key, value, updated_at: new Date().toISOString() });
  if (error) throw new Error(`connector_state ${key}: ${error.message}`);
}

/** Encrypted per-connection secrets (Slack bot/user tokens, webhook secrets...). */
export async function putSecret(accountId: string, name: string, value: string): Promise<void> {
  const { error } = await adminClient()
    .from("connector_secrets")
    .upsert({ account_id: accountId, name, value_enc: encryptSecret(value), updated_at: new Date().toISOString() });
  if (error) throw new Error(`connector_secrets ${name}: ${error.message}`);
}

export async function getSecret(accountId: string, name: string): Promise<string | null> {
  const { data } = await adminClient()
    .from("connector_secrets")
    .select("value_enc")
    .eq("account_id", accountId)
    .eq("name", name)
    .maybeSingle();
  return data?.value_enc ? decryptSecret(data.value_enc) : null;
}

/** Records a webhook delivery; false if we've already seen it (providers retry and duplicate). */
export async function firstDelivery(provider: string, eventId: string): Promise<boolean> {
  const { error } = await adminClient().from("webhook_events").insert({ provider, event_id: eventId });
  if (!error) return true;
  if (error.code === "23505") return false;
  throw new Error(`webhook_events: ${error.message}`);
}

/** Upserts a connected_accounts row and returns its id. */
export async function upsertAccount(row: {
  provider: string;
  external_account_id: string;
  display_name?: string | null;
  business_id?: string | null;
  scopes?: string[];
}): Promise<string> {
  const { data, error } = await adminClient()
    .from("connected_accounts")
    .upsert({ status: "active", last_error: null, ...row }, { onConflict: "provider,external_account_id" })
    .select("id")
    .single();
  if (error) throw new Error(`connected_accounts: ${error.message}`);
  return data.id;
}

export function hmacHex(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload).digest("hex");
}

export function hmacBase64(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64");
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Signed, expiring OAuth state for connector callbacks (same idea as the Google flow). */
export function signConnectorState(provider: string, secret: string, extra: Record<string, unknown> = {}): string {
  const body = Buffer.from(JSON.stringify({ p: provider, t: Date.now(), ...extra })).toString("base64url");
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
}

export function verifyConnectorState(state: string, provider: string, secret: string, maxAgeMs = 15 * 60_000) {
  const [body, sig] = state.split(".");
  if (!body || !sig || !safeEqual(sig, createHmac("sha256", secret).update(body).digest("base64url"))) {
    throw new Error("Bad state");
  }
  const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { p: string; t: number } & Record<string, unknown>;
  if (parsed.p !== provider || Date.now() - parsed.t > maxAgeMs) throw new Error("Expired state");
  return parsed;
}

/** Retries fetch on 429/5xx with Retry-After or exponential backoff. */
export async function fetchWithRetry(url: string, init: RequestInit, tries = 4): Promise<Response> {
  let last: Response | null = null;
  for (let i = 0; i < tries; i++) {
    const res = await fetch(url, init);
    if (res.status !== 429 && res.status < 500) return res;
    last = res;
    const retryAfter = Number(res.headers.get("retry-after"));
    const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 500 * 2 ** i + Math.random() * 250;
    await new Promise((r) => setTimeout(r, Math.min(wait, 20_000)));
  }
  return last!;
}
