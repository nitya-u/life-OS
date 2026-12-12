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

/** Slack user ids (U…, or W… on Enterprise Grid). */
export const isSlackUserId = (s: string) => /^[UW][A-Z0-9]{6,}$/.test(s);

const dmCache = new Map<string, string>();

/**
 * The DM (or group DM, for several users) between Nitya and `users`. Uses conversations.open
 * (needs the im:write / mpim:write user scopes). If the token was granted before those scopes
 * were added, falls back to finding the existing 1:1 DM with conversations.list (im:read).
 */
async function openDm(token: string, users: string[]): Promise<string> {
  const key = users.slice().sort().join(",");
  const hit = dmCache.get(key);
  if (hit) return hit;
  try {
    const r = await slackApi<{ channel: { id: string } }>("conversations.open", token, { users: key });
    dmCache.set(key, r.channel.id);
    return r.channel.id;
  } catch (e) {
    const msg = String((e as Error).message ?? e);
    if (!msg.includes("missing_scope")) throw e;
    if (users.length === 1) {
      let cursor: string | undefined;
      do {
        const r = await slackApi<{ channels: { id: string; user?: string }[]; response_metadata?: { next_cursor?: string } }>("conversations.list", token, { types: "im", limit: 1000, exclude_archived: true, cursor });
        const im = r.channels.find((c) => c.user === users[0]);
        if (im) {
          dmCache.set(key, im.id);
          return im.id;
        }
        cursor = r.response_metadata?.next_cursor || undefined;
      } while (cursor);
    }
    throw new Error(
      users.length > 1
        ? "Slack needs the mpim:write permission to start a group DM. Reconnect Slack in Haven Settings after updating the app."
        : "There's no Slack DM with this person yet, and Slack needs the im:write permission to start one. Reconnect Slack in Haven Settings after updating the app.",
    );
  }
}

/**
 * Posts as Nitya (user token), so it reads as his own message. Only called for a message
 * he approved. `target` is a channel id, a Slack user id (a DM is opened first), or several
 * user ids joined by commas (a group DM).
 */
export async function postAsNitya(target: string, text: string, threadTs?: string): Promise<{ channel: string; ts: string }> {
  const acct = await slackAccount();
  if (!acct) throw new Error("Slack isn't connected");
  const token = await getSecret(acct.id, "user_token");
  if (!token) throw new Error("Slack was connected without posting permission; reconnect it");
  let channel = target.trim();
  const ids = channel.split(",").map((x) => x.trim()).filter(Boolean);
  if (ids.length && ids.every(isSlackUserId)) channel = await openDm(token, ids);
  else if (!/^[CDG][A-Z0-9]{6,}$/.test(channel)) throw new Error(`"${target}" isn't a Slack person or channel Martha knows. Ask her to redraft it to someone by name.`);
  const r = await slackApi<{ channel: string; ts: string }>("chat.postMessage", token, { channel, text, thread_ts: threadTs, unfurl_links: false });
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

// ---- Who a Slack draft goes to -----------------------------------------------------------

let directory: { at: number; users: SlackUser[] } | null = null;
async function slackDirectory(): Promise<SlackUser[]> {
  if (directory && Date.now() - directory.at < 3600_000) return directory.users;
  const acct = await slackAccount();
  const token = acct ? await getSecret(acct.id, "bot_token") : null;
  if (!token) return [];
  const users: SlackUser[] = [];
  let cursor: string | undefined;
  do {
    const r = await slackApi<{ members: SlackUser[]; response_metadata?: { next_cursor?: string } }>("users.list", token, { limit: 200, cursor });
    users.push(...r.members.filter((u) => !u.deleted && !u.is_bot && u.id !== "USLACKBOT"));
    cursor = r.response_metadata?.next_cursor || undefined;
  } while (cursor);
  directory = { at: Date.now(), users };
  return users;
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9@._ -]/g, " ").replace(/\s+/g, " ").trim();

/** One person, by Slack id, email, or name ("Aishwarya (Aishu)", "Rahela", "Sahil Singh"). */
async function slackIdForOne(who: string): Promise<string | null> {
  const raw = who.trim().replace(/^@/, "");
  if (isSlackUserId(raw)) return raw;
  const db = adminClient();
  const q = norm(raw);
  if (!q) return null;
  if (q.includes("@")) {
    const { data } = await db.from("people").select("slack_user_id").contains("emails", [q]).not("slack_user_id", "is", null).limit(1).maybeSingle();
    if (data?.slack_user_id) return data.slack_user_id;
    return (await slackDirectory().catch(() => [])).find((u) => u.profile.email?.toLowerCase() === q)?.id ?? null;
  }
  const { data: known } = await db.from("people").select("name, slack_user_id").not("slack_user_id", "is", null);
  const people = (known ?? []).map((p) => ({ id: p.slack_user_id as string, names: [norm(p.name)] }));
  const dir = (await slackDirectory().catch(() => [])).map((u) => ({ id: u.id, names: [u.profile.real_name, u.real_name, u.profile.display_name].filter(Boolean).map((n) => norm(n!)) }));
  const pick = (pool: { id: string; names: string[] }[], test: (n: string) => boolean) => {
    const ids = [...new Set(pool.filter((p) => p.names.some(test)).map((p) => p.id))];
    return ids.length === 1 ? ids[0] : null;
  };
  const words = q.split(" ").filter((w) => w.length >= 3);
  const wordIn = (w: string) => (n: string) => n.split(" ").includes(w);
  for (const pool of [people, dir]) {
    const hit =
      pick(pool, (n) => n === q) ??
      pick(pool, (n) => n.includes(q)) ??
      words.map((w) => pick(pool, wordIn(w))).find(Boolean) ??
      null;
    if (hit) return hit;
  }
  return null;
}

/**
 * Slack ids for a draft's "to": one person or several ("Rahela, Sahil" / "Rahela and Sahil"
 * becomes a group DM). Channel ids pass through. Null names whoever couldn't be found.
 */
export async function resolveSlackTarget(to: string): Promise<{ target: string } | { missing: string }> {
  const t = to.trim();
  if (/^[CDG][A-Z0-9]{6,}$/.test(t)) return { target: t };
  const parts = t.split(/\s*(?:,|&|\band\b|\+)\s*/i).map((p) => p.trim()).filter(Boolean);
  const ids: string[] = [];
  // Try the whole thing as one name first ("Rahela Narmawala" shouldn't split).
  const whole = parts.length > 1 ? await slackIdForOne(t) : null;
  if (whole) return { target: whole };
  for (const p of parts) {
    const id = await slackIdForOne(p);
    if (!id) return { missing: p };
    if (!ids.includes(id)) ids.push(id);
  }
  return ids.length ? { target: ids.join(",") } : { missing: t };
}
