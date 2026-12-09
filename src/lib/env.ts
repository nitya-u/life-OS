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
  /** Silent Haiku first pass on email (audit item 2). On unless EMAIL_PRESCREEN_SHADOW=off. */
  prescreenShadow: () => process.env.EMAIL_PRESCREEN_SHADOW !== "off",
  /**
   * Everyday model for Martha's chat and background jobs (Nitya, 9 Dec: Sonnet by default).
   * Note: Vercel has CLAUDE_MODEL=claude-opus-5-5 from day one; it now only sets the deep model.
   */
  claudeModel: () => process.env.MARTHA_MODEL || "claude-sonnet-5-5",
  /** Strategic thinking: the chat's Opus toggle, the week plan and statement audits. */
  deepModel: () => process.env.CLAUDE_DEEP_MODEL || process.env.CLAUDE_MODEL || "claude-opus-5-5",
  /** Reading email into tasks. Nitya (9 Dec) kept this on Opus: task capture quality matters most. */
  emailModel: () => process.env.EMAIL_MODEL || process.env.CLAUDE_DEEP_MODEL || process.env.CLAUDE_MODEL || "claude-opus-5-5",
  /** Phone calls need a fast first word; Sonnet answers much sooner than Opus. */
  voiceModel: () => process.env.VOICE_MODEL || "claude-sonnet-5-5",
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
  // Connectors (all optional until Nitya adds them; each feature reports "not set up" instead of failing).
  optional: (name: string): string | null => process.env[name]?.trim() || null,
  clickupToken: () => process.env.CLICKUP_API_TOKEN?.trim() || null,
  clickupTasksListId: () => process.env.CLICKUP_TASKS_LIST_ID || "901602933517", // "Nitya's Tasks"
  clickupTeamDirectoryListId: () => process.env.CLICKUP_TEAM_LIST_ID || "901602719578",
  clickupClientsListId: () => process.env.CLICKUP_CLIENTS_LIST_ID || "901612589604",
  notionToken: () => process.env.NOTION_TOKEN?.trim() || null,
  whoopClientId: () => required("WHOOP_CLIENT_ID"),
  whoopClientSecret: () => required("WHOOP_CLIENT_SECRET"),
  slackClientId: () => required("SLACK_CLIENT_ID"),
  slackClientSecret: () => required("SLACK_CLIENT_SECRET"),
  slackSigningSecret: () => required("SLACK_SIGNING_SECRET"),
  elevenLabsKey: () => process.env.ELEVENLABS_API_KEY?.trim() || null,
  voiceLlmSecret: () => required("VOICE_LLM_SECRET"),
  vaultEncryptionKey: () => process.env.VAULT_ENCRYPTION_KEY?.trim() || null,
  timezone: "Asia/Calcutta",
};
