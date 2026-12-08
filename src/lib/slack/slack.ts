import "server-only";
import { adminClient } from "../supabase/admin";
import { env } from "../env";
import { redactSensitive } from "../redact";
import { indexItem } from "../search-index";
import { fetchWithRetry, getSecret, getState, putSecret, setState, signConnectorState, upsertAccount } from "../connectors/store";
import manifest from "../../../slack/manifest.json";

export const slackConfigured = () => !!(process.env.SLACK_CLIENT_ID && process.env.SLACK_CLIENT_SECRET && process.env.SLACK_SIGNING_SECRET);
export const slackRedirectUri = () => `${env.appBaseUrl()}/api/slack/callback`;

export function slackConsentUrl() {
  const u = new URL("https://slack.com/oauth/v2/authorize");
  u.searchParams.set("client_id", env.slackClientId());
  u.searchParams.set("scope", manifest.oauth_config.scopes.bot.join(","));
  u.searchParams.set("user_scope", manifest.oauth_config.scopes.user.join(","));
  u.searchParams.set("redirect_uri", slackRedirectUri());
  u.searchParams.set("state", signConnectorState("slack", env.tokenEncryptionKey()));
  return u.toString();
}

type SlackRes = { ok: boolean; error?: string; [k: string]: unknown };

/** Calls a Slack Web API method. Retries on 429 (Retry-After) and 5xx. */
export async function slackApi<T = SlackRes>(method: string, token: string, params: Record<string, string | number | boolean | undefined> = {}): Promise<T & SlackRes> {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) body.set(k, String(v));
  const res = await fetchWithRetry(`https://slack.com/api/${method}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const json = (await res.json()) as T & SlackRes;
  if (!json.ok) throw new Error(`Slack ${method}: ${json.error}`);
  return json;
}

export async function completeSlack(code: string): Promise<string> {
  const res = await fetch("https://slack.com/api/oauth.v2.access", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: env.slackClientId(), client_secret: env.slackClientSecret(), redirect_uri: slackRedirectUri() }),
  });
  const t = (await res.json()) as SlackRes & {
    access_token: string;
    scope: string;
    team: { id: string; name: string };
    authed_user: { id: string; access_token?: string; scope?: string };
  };
  if (!t.ok) throw new Error(`Slack install: ${t.error}`);
  const { data: biz } = await adminClient().from("businesses").select("id").eq("slug", "social-sherpa").maybeSingle();
  const id = await upsertAccount({
    provider: "slack",
    external_account_id: t.team.id,
    display_name: `Slack: ${t.team.name}`,
    business_id: biz?.id ?? null,
    scopes: [...t.scope.split(","), ...(t.authed_user.scope ?? "").split(",").filter(Boolean)],
  });
  await putSecret(id, "bot_token", t.access_token);
  if (t.authed_user.access_token) await putSecret(id, "user_token", t.authed_user.access_token);
  await setState(`slack.${t.team.id}`, { accountId: id, userId: t.authed_user.id, team: t.team.name });
  await linkPeople(id).catch(() => undefined);
  return id;
}

type TeamState = { accountId: string; userId: string; team: string };
export const teamState = (teamId: string) => getState<TeamState>(`slack.${teamId}`);

async function slackAccount(): Promise<{ id: string; team: string } | null> {
  const { data } = await adminClient().from("connected_accounts").select("id, external_account_id").eq("provider", "slack").eq("status", "active").limit(1).maybeSingle();
  return data ? { id: data.id, team: data.external_account_id } : null;
}

type SlackUser = { id: string; deleted?: boolean; is_bot?: boolean; real_name?: string; profile: { email?: string; real_name?: string; display_name?: string } };

const nameCache = new Map<string, { name: string; email: string | null }>();
async function userInfo(token: string, userId: string) {
  const hit = nameCache.get(userId);
  if (hit) return hit;
  try {
    const r = await slackApi<{ user: SlackUser }>("users.info", token, { user: userId });
    const v = { name: r.user.profile.real_name || r.user.real_name || r.user.profile.display_name || userId, email: r.user.profile.email?.toLowerCase() ?? null };
    nameCache.set(userId, v);
    return v;
  } catch {
    return { name: userId, email: null };
  }
}

/** Fills people.slack_user_id by matching Slack profile emails to people already known from ClickUp/email. */
export async function linkPeople(accountId?: string): Promise<number> {
  const acct = accountId ? { id: accountId } : await slackAccount();
  if (!acct) return 0;
  const token = await getSecret(acct.id, "bot_token");
  if (!token) return 0;
  const db = adminClient();
  let cursor: string | undefined;
  let linked = 0;
  do {
    const r = await slackApi<{ members: SlackUser[]; response_metadata?: { next_cursor?: string } }>("users.list", token, { limit: 200, cursor });
    for (const u of r.members) {
      const email = u.profile.email?.toLowerCase();
      if (!email || u.deleted || u.is_bot) continue;
      const { data } = await db.from("people").update({ slack_user_id: u.id }).contains("emails", [email]).is("slack_user_id", null).select("id");
      linked += data?.length ?? 0;
    }
    cursor = r.response_metadata?.next_cursor || undefined;
  } while (cursor);
  return linked;
}

export type SlackMessageEvent = {
  type: "message";
  subtype?: string;
  channel: string;
  channel_type?: "im" | "mpim" | "channel" | "group";
  user?: string;
  bot_id?: string;
  text?: string;
  ts: string;
  thread_ts?: string;
};

/**
 * Keeps a Slack message if it matters to Nitya: any DM or group DM, a channel message that
 * mentions her, or a reply in a thread she is part of. Stored like email so extraction turns
 * asks into tasks and search finds it.
 */
export async function captureSlackMessage(teamId: string, ev: SlackMessageEvent): Promise<boolean> {
  if (ev.subtype && ev.subtype !== "thread_broadcast" && ev.subtype !== "file_share") return false;
  if (ev.bot_id || !ev.user || !ev.text?.trim()) return false;
  const team = await teamState(teamId);
  if (!team) return false;
  const db = adminClient();
  const rootTs = ev.thread_ts ?? ev.ts;
  const externalId = `${ev.channel}:${rootTs}`;
  const isDm = ev.channel_type === "im" || ev.channel_type === "mpim";
  const mentionsMe = ev.text.includes(`<@${team.userId}>`);
  const fromMe = ev.user === team.userId;

  // Nitya speaking in a channel or DM answers whatever was asked of him there before this message,
  // even when he answers outside the thread (those messages aren't stored, so settle here).
  if (fromMe) {
    const at = Number(ev.ts) * 1000;
    let q = db
      .from("threads")
      .update({ status: "waiting", reply_settled_at: new Date().toISOString(), reply_settled_reason: "You answered in Slack" })
      .eq("source", "slack")
      .eq("account_id", team.accountId)
      .eq("status", "needs_reply")
      .lt("last_message_at", new Date(at).toISOString());
    // A thread reply answers that thread; a DM answers the DM; a top-level channel post answers
    // asks in that channel from the last day only (busy channels have unrelated asks).
    if (ev.thread_ts && !isDm) q = q.eq("external_id", externalId);
    else q = q.like("external_id", `${ev.channel}:%`).gt("last_message_at", new Date(at - (isDm ? 7 : 1) * 86_400_000).toISOString());
    await q;
  }

  const { data: existing } = await db.from("threads").select("id, business_id, participants").eq("source", "slack").eq("account_id", team.accountId).eq("external_id", externalId).maybeSingle();
  if (!isDm && !mentionsMe && !existing) return false;

  const token = (await getSecret(team.accountId, "user_token")) ?? (await getSecret(team.accountId, "bot_token"));
  if (!token) return false;
  const author = await userInfo(token, ev.user);
  const text = redactSensitive(await readableText(token, ev.text));
  const sentAt = new Date(Number(ev.ts) * 1000).toISOString();
  const participants = new Map<string, { name: string; email: string }>();
  for (const p of (existing?.participants as { name: string; email: string }[]) ?? []) participants.set(p.email, p);
  if (!fromMe) participants.set(author.email ?? `slack:${ev.user}`, { name: author.name, email: author.email ?? `slack:${ev.user}` });

  const channelName = isDm ? (ev.channel_type === "im" ? `DM with ${author.name}` : "Group DM") : await channelLabel(token, ev.channel);
  const { data: biz } = await db.from("connected_accounts").select("business_id").eq("id", team.accountId).single();
  const { data: thread, error } = await db
    .from("threads")
    .upsert(
      {
        source: "slack",
        account_id: team.accountId,
        external_id: externalId,
        subject: existing ? undefined : `Slack ${channelName}: ${text.slice(0, 80)}`,
        business_id: existing?.business_id ?? biz?.business_id ?? null,
        participants: [...participants.values()],
        last_message_at: sentAt,
      },
      { onConflict: "source,account_id,external_id" },
    )
    .select("id, subject")
    .single();
  if (error) throw error;

  const { data: rows } = await db
    .from("messages")
    .upsert(
      {
        thread_id: thread.id,
        external_id: ev.ts,
        direction: fromMe ? "outbound" : "inbound",
        from_email: author.email,
        from_name: author.name,
        sent_at: sentAt,
        snippet: text.slice(0, 200),
        body_text: text,
        labels: [`slack:${ev.channel}`, ...(ev.thread_ts ? [`slack_thread:${ev.thread_ts}`] : [])],
        extraction_status: fromMe ? "skipped" : "pending",
      },
      { onConflict: "thread_id,external_id", ignoreDuplicates: true },
    )
    .select("id");
  for (const r of rows ?? []) {
    await indexItem({ source: "messages", sourceId: r.id, businessId: existing?.business_id ?? biz?.business_id ?? null, occurredAt: sentAt, text: `Slack ${channelName}\nFrom: ${author.name}\n\n${text}` });
  }
  return !!rows?.length;
}

const channelCache = new Map<string, string>();
async function channelLabel(token: string, channel: string) {
  if (channelCache.has(channel)) return channelCache.get(channel)!;
  try {
    const r = await slackApi<{ channel: { name?: string } }>("conversations.info", token, { channel });
    const v = r.channel.name ? `#${r.channel.name}` : "channel";
    channelCache.set(channel, v);
    return v;
  } catch {
    return "channel";
  }
}

/** Turns <@U123> into @Name so Claude and search see people, not ids. */
async function readableText(token: string, text: string) {
  const ids = [...new Set([...text.matchAll(/<@([A-Z0-9]+)>/g)].map((m) => m[1]))];
  let out = text;
  for (const id of ids) out = out.replaceAll(`<@${id}>`, `@${(await userInfo(token, id)).name}`);
  return out.replace(/<(https?:[^|>]+)\|([^>]+)>/g, "$2 ($1)").replace(/<#[A-Z0-9]+\|([^>]+)>/g, "#$1");
}

/**
 * Posts as Nitya (user token), so it reads as her own message. Only called for a message
 * she approved. `target` is a channel id, or a Slack user id (a DM is opened first).
 */
export async function postAsNitya(target: string, text: string, threadTs?: string): Promise<{ channel: string; ts: string }> {
  const acct = await slackAccount();
  if (!acct) throw new Error("Slack isn't connected");
  const token = await getSecret(acct.id, "user_token");
  if (!token) throw new Error("Slack was connected without posting permission; reconnect it");
  let channel = target;
  if (/^U[A-Z0-9]+$/.test(target)) {
    const r = await slackApi<{ channel: { id: string } }>("conversations.open", token, { users: target });
    channel = r.channel.id;
  }
  const r = await slackApi<{ channel: string; ts: string }>("chat.postMessage", token, { channel, text, thread_ts: threadTs });
  return { channel: r.channel, ts: r.ts };
}

/** Daily: keep people ↔ Slack ids fresh. */
export async function runSlack(): Promise<Record<string, unknown>> {
  const acct = await slackAccount();
  if (!acct) return { skipped: "not connected" };
  const last = await getState<{ at: number }>("slack.people");
  if (last && Date.now() - last.at < 24 * 3600_000) return { skipped: "fresh" };
  const linked = await linkPeople(acct.id);
  await setState("slack.people", { at: Date.now() });
  return { linked };
}

// ---- Martha's own DM with Nitya (bot user) --------------------------------------------

/** The DM channel between Martha's bot user and Nitya, opened once and remembered. Null if Slack lacks the bot scopes. */
export async function marthaDm(teamId?: string): Promise<{ team: string; channel: string; botToken: string; userId: string } | null> {
  const acct = await slackAccount();
  if (!acct || (teamId && acct.team !== teamId)) return null;
  const team = await teamState(acct.team);
  const botToken = await getSecret(acct.id, "bot_token");
  if (!team || !botToken) return null;
  const key = `slack.${acct.team}.marthaDm`;
  const saved = await getState<{ channel?: string; tokenTail: string; failedAt?: number }>(key);
  // Without the bot scopes (app not reinstalled yet) don't retry on every DM: once an hour.
  if (!saved?.channel && saved?.tokenTail === botToken.slice(-6) && saved.failedAt && Date.now() - saved.failedAt < 3600_000) return null;
  // A reinstall gives a new bot token: re-open the DM then (cheap, idempotent).
  if (saved?.channel && saved.tokenTail === botToken.slice(-6)) return { team: acct.team, channel: saved.channel, botToken, userId: team.userId };
  try {
    const r = await slackApi<{ channel: { id: string } }>("conversations.open", botToken, { users: team.userId });
    await setState(key, { channel: r.channel.id, tokenTail: botToken.slice(-6) });
    return { team: acct.team, channel: r.channel.id, botToken, userId: team.userId };
  } catch (e) {
    console.error("slack martha dm unavailable", String((e as Error).message ?? e));
    await setState(key, { tokenTail: botToken.slice(-6), failedAt: Date.now() });
    return null;
  }
}

/** Markdown from Claude -> Slack mrkdwn. */
export function toMrkdwn(md: string): string {
  return md
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, "<$2|$1>")
    .replace(/\*\*([^*]+)\*\*/g, "*$1*")
    .replace(/^#{1,6}\s+(.+)$/gm, "*$1*")
    .replace(/^\s*[-*]\s+/gm, "• ");
}

/** Martha messages Nitya in their Slack DM. Returns false when Slack isn't set up for it. */
export async function slackToNitya(text: string): Promise<boolean> {
  const dm = await marthaDm();
  if (!dm) return false;
  await slackApi("chat.postMessage", dm.botToken, { channel: dm.channel, text: toMrkdwn(text), unfurl_links: false });
  return true;
}
