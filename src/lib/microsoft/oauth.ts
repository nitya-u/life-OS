import "server-only";
import { adminClient } from "../supabase/admin";
import { decryptSecret, encryptSecret } from "../crypto";
import { env } from "../env";
import { signState } from "../google/oauth";

// Delegated permissions. Mail.ReadWrite.Shared / Calendars.Read.Shared cover shared
// mailboxes like contact@ that the signed-in user has access to.
export const MS_SCOPES = [
  "openid",
  "email",
  "profile",
  "offline_access",
  "User.Read",
  "Mail.ReadWrite",
  "Mail.ReadWrite.Shared",
  "Mail.Send",
  "Mail.Send.Shared",
  "Calendars.ReadWrite",
  "Calendars.Read.Shared",
];

const authority = () => `https://login.microsoftonline.com/${env.msTenantId()}/oauth2/v2.0`;
const redirectUri = () => `${env.appBaseUrl()}/api/microsoft/callback`;

export function msConsentUrl(businessId: string | null, loginHint?: string) {
  const url = new URL(`${authority()}/authorize`);
  url.search = new URLSearchParams({
    client_id: env.msClientId(),
    response_type: "code",
    redirect_uri: redirectUri(),
    response_mode: "query",
    scope: MS_SCOPES.join(" "),
    state: signState({ businessId }),
    prompt: "select_account",
    ...(loginHint ? { login_hint: loginHint } : {}),
  }).toString();
  return url.toString();
}

type TokenResponse = { access_token: string; refresh_token?: string; expires_in: number; scope: string };

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(`${authority()}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.msClientId(),
      client_secret: env.msClientSecret(),
      redirect_uri: redirectUri(),
      scope: MS_SCOPES.join(" "),
      ...params,
    }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`Microsoft token error: ${body.error}: ${body.error_description ?? ""}`.slice(0, 400));
  return body as TokenResponse;
}

async function saveTokens(accountId: string, t: TokenResponse, previousRefresh?: string) {
  const refresh = t.refresh_token ?? previousRefresh;
  if (!refresh) throw new Error("Microsoft did not return a refresh token");
  const { error } = await adminClient().from("account_tokens").upsert({
    account_id: accountId,
    refresh_token_enc: encryptSecret(refresh), // Microsoft rotates refresh tokens: always keep the newest
    access_token_enc: encryptSecret(t.access_token),
    access_token_expires_at: new Date(Date.now() + (t.expires_in - 120) * 1000).toISOString(),
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
}

export async function completeMsConnection(code: string, businessId: string | null): Promise<string> {
  const tokens = await tokenRequest({ grant_type: "authorization_code", code });
  const meRes = await fetch("https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName,displayName", {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  const me = (await meRes.json()) as { mail?: string; userPrincipalName?: string; displayName?: string };
  const email = (me.mail ?? me.userPrincipalName ?? "").toLowerCase();
  if (!email) throw new Error("Could not read the Microsoft account's email");

  const { data: acct, error } = await adminClient()
    .from("connected_accounts")
    .upsert(
      {
        provider: "microsoft",
        external_account_id: email,
        display_name: me.displayName ?? email,
        business_id: businessId,
        scopes: tokens.scope.split(" "),
        status: "active",
        mailbox_type: "user",
        last_error: null,
      },
      { onConflict: "provider,external_account_id" },
    )
    .select("id")
    .single();
  if (error) throw error;
  await saveTokens(acct.id, tokens);
  return acct.id;
}

/** A valid Graph access token for an account (a shared mailbox uses its owner's tokens). */
export async function msAccessToken(accountId: string): Promise<string> {
  const db = adminClient();
  const { data: acct } = await db.from("connected_accounts").select("token_account_id").eq("id", accountId).single();
  const tokenAccount = acct?.token_account_id ?? accountId;
  const { data, error } = await db
    .from("account_tokens")
    .select("refresh_token_enc, access_token_enc, access_token_expires_at")
    .eq("account_id", tokenAccount)
    .single();
  if (error || !data) throw new Error(`No tokens for account ${tokenAccount}`);
  if (data.access_token_enc && data.access_token_expires_at && new Date(data.access_token_expires_at) > new Date()) {
    return decryptSecret(data.access_token_enc);
  }
  const refresh = decryptSecret(data.refresh_token_enc);
  const fresh = await tokenRequest({ grant_type: "refresh_token", refresh_token: refresh });
  await saveTokens(tokenAccount, fresh, refresh);
  return fresh.access_token;
}
