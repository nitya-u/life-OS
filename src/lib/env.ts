/** Server-side environment, read lazily so builds don't need every secret. */
function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}

export const env = {
  supabaseUrl: () => required("NEXT_PUBLIC_SUPABASE_URL"),
  supabasePublishableKey: () => required("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"),
  supabaseSecretKey: () => required("SUPABASE_SECRET_KEY"),
  ownerEmail: () => required("OWNER_EMAIL").trim().toLowerCase(),
  claudeModel: () => process.env.CLAUDE_MODEL || "claude-opus-5-5",
  googleClientId: () => required("GOOGLE_CLIENT_ID"),
  googleClientSecret: () => required("GOOGLE_CLIENT_SECRET"),
  gmailPubsubTopic: () => process.env.GMAIL_PUBSUB_TOPIC || null,
  gmailPushServiceAccount: () => required("GMAIL_PUSH_SERVICE_ACCOUNT"),
  gmailPushAudience: () => required("GMAIL_PUSH_AUDIENCE"),
  msClientId: () => required("MS_CLIENT_ID"),
  msClientSecret: () => required("MS_CLIENT_SECRET"),
  // Directory (tenant) id of the Prospicience Microsoft 365 org, or "organizations".
  msTenantId: () => process.env.MS_TENANT_ID || "organizations",
  appBaseUrl: () => (process.env.APP_BASE_URL || "http://localhost:3000").replace(/\/$/, ""),
  tokenEncryptionKey: () => required("TOKEN_ENCRYPTION_KEY"),
  cronSecret: () => required("CRON_SECRET"),
  timezone: "Asia/Calcutta",
};
