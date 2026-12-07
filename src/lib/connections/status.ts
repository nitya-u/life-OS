import "server-only";
import { adminClient } from "../supabase/admin";
import { getState } from "../connectors/store";

export type ConnectorStatus = {
  key: string;
  name: string;
  purpose: string;
  state: "needs_setup" | "ready_to_connect" | "connected" | "needs_reauth";
  accounts: { label: string; status: string; lastSyncedAt: string | null; error: string | null }[];
  connectUrl: string | null;
  missingEnv: string[];
  note?: string;
};

const has = (...names: string[]) => names.filter((n) => !process.env[n]);

/** One list for the Settings page: what's connected, what's waiting for a key, and what's broken. */
export async function connectionStatus(): Promise<ConnectorStatus[]> {
  const { data: accts } = await adminClient().from("connected_accounts").select("provider, display_name, external_account_id, status, last_synced_at, last_error");
  const by = (p: string) => (accts ?? []).filter((a) => a.provider === p).map((a) => ({ label: a.display_name ?? a.external_account_id, status: a.status, lastSyncedAt: a.last_synced_at, error: a.last_error }));
  const notionHook = await getState<{ token: string }>("notion.webhook");
  const notionDbs = await getState<{ root: string }>("notion.dbs");

  const build = (key: string, name: string, purpose: string, provider: string | null, env: string[], connectUrl: string | null, note?: string): ConnectorStatus => {
    const missingEnv = has(...env);
    const accounts = provider ? by(provider) : [];
    const state: ConnectorStatus["state"] = missingEnv.length
      ? "needs_setup"
      : accounts.some((a) => a.status === "needs_reauth")
        ? "needs_reauth"
        : accounts.length || (!provider && !missingEnv.length)
          ? "connected"
          : "ready_to_connect";
    return { key, name, purpose, state, accounts, connectUrl: missingEnv.length ? null : connectUrl, missingEnv, note };
  };

  return [
    build("google", "Google (Gmail, Calendar, Drive, Meet notes)", "Six Workspace inboxes and calendars, Gemini meeting notes", "google", ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"], "/api/google/connect"),
    build("microsoft", "Microsoft (Outlook)", "Prospicience mail and calendar", "microsoft", ["MS_CLIENT_ID", "MS_CLIENT_SECRET"], "/api/microsoft/connect"),
    build("clickup", "ClickUp", "Tasks in Nitya's Tasks, team, clients, delegation", "clickup", ["CLICKUP_API_TOKEN"], null, "Connected by token; syncs every 10 minutes"),
    build("slack", "Slack (Sherpa)", "DMs and mentions in, messages as Nitya out", "slack", ["SLACK_CLIENT_ID", "SLACK_CLIENT_SECRET", "SLACK_SIGNING_SECRET"], "/api/slack/connect"),
    build(
      "notion",
      "Notion",
      "Journal, family and friends, life admin, meeting notes, weekly reviews",
      null,
      ["NOTION_TOKEN"],
      null,
      notionDbs ? (notionHook ? `Webhook verification token: ${notionHook.token}` : "Databases created") : 'Share a page named "Haven" with the integration',
    ),
    build("whoop", "Whoop", "Recovery, sleep, strain and workouts", "whoop", ["WHOOP_CLIENT_ID", "WHOOP_CLIENT_SECRET"], "/api/whoop/connect"),
    build("voice", "Voice and calls", "Talk to Martha in the app; Martha can ring your phone", null, ["ELEVENLABS_API_KEY", "ELEVENLABS_AGENT_ID", "VOICE_LLM_SECRET"], null),
    build("vault", "Personal documents", "Passport, PAN, bank details and scans, kept in Notion > Documents", null, ["NOTION_TOKEN"], null),
  ];
}
