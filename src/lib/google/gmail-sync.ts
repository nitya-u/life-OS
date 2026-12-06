import "server-only";
import { google, type gmail_v1 } from "googleapis";
import { adminClient } from "../supabase/admin";
import { redactSensitive } from "../redact";
import { indexItem } from "../search-index";
import { env } from "../env";
import { clientForAccount, isAuthRevoked } from "./oauth";
import { parseMessage, type ParsedMessage } from "./gmail-parse";

type Account = {
  id: string;
  external_account_id: string; // the account's email
  business_id: string | null;
  gmail_history_id: string | null;
  send_as: string[];
};

const BACKFILL_QUERY = "newer_than:14d -in:chats -category:promotions -category:social";
const MAX_THREADS_PER_RUN = 60; // keeps one run inside a serverless time limit

async function loadAccount(accountId: string): Promise<Account> {
  const { data, error } = await adminClient()
    .from("connected_accounts")
    .select("id, external_account_id, business_id, gmail_history_id, send_as")
    .eq("id", accountId)
    .single();
  if (error) throw error;
  return data as Account;
}

async function businessForDomains(emails: string[]): Promise<string | null> {
  const domains = [...new Set(emails.map((e) => e.split("@")[1]).filter(Boolean))];
  if (!domains.length) return null;
  const { data } = await adminClient()
    .from("businesses")
    .select("id, domains")
    .overlaps("domains", domains)
    .limit(1);
  return data?.[0]?.id ?? null;
}

/** Fetches a full thread and stores any messages we haven't seen. Returns the count of new messages. */
async function syncThread(gmail: gmail_v1.Gmail, account: Account, threadId: string): Promise<number> {
  const db = adminClient();
  const { data: thread } = await gmail.users.threads.get({ userId: "me", id: threadId, format: "full" });
  const parsed = (thread.messages ?? []).map(parseMessage);
  if (!parsed.length) return 0;

  const me = new Set([account.external_account_id, ...account.send_as].map((e) => e.toLowerCase()));
  const isOutbound = (m: ParsedMessage) => !!m.from && me.has(m.from.email);
  const participants = new Map<string, { name: string | null; email: string }>();
  for (const m of parsed) for (const a of [m.from, ...m.to, ...m.cc]) if (a && !me.has(a.email)) participants.set(a.email, a);

  const last = parsed[parsed.length - 1];
  const isBulk = parsed.every((m) => m.isBulk || isOutbound(m)) && parsed.some((m) => m.isBulk);
  const businessId = (await businessForDomains([...participants.keys()])) ?? account.business_id;

  const { data: threadRow, error: threadErr } = await db
    .from("threads")
    .upsert(
      {
        source: "gmail",
        account_id: account.id,
        external_id: threadId,
        subject: redactSensitive(parsed[0].subject),
        business_id: businessId,
        participants: [...participants.values()],
        is_bulk: isBulk,
        last_message_at: last.sentAt.toISOString(),
      },
      { onConflict: "source,account_id,external_id" },
    )
    .select("id")
    .single();
  if (threadErr) throw threadErr;

  const { data: existing } = await db.from("messages").select("external_id").eq("thread_id", threadRow.id);
  const seen = new Set((existing ?? []).map((r) => r.external_id));
  const fresh = parsed.filter((m) => !seen.has(m.externalId));
  if (!fresh.length) return 0;

  const { data: inserted, error } = await db
    .from("messages")
    .insert(
      fresh.map((m) => ({
        thread_id: threadRow.id,
        external_id: m.externalId,
        direction: isOutbound(m) ? "outbound" : "inbound",
        from_email: m.from?.email ?? null,
        from_name: m.from?.name ?? null,
        to_emails: m.to.map((a) => a.email),
        cc_emails: m.cc.map((a) => a.email),
        sent_at: m.sentAt.toISOString(),
        snippet: redactSensitive(m.snippet),
        body_text: redactSensitive(m.bodyText),
        labels: m.labels,
        // Bulk mail is kept for search but never sent to Claude for task extraction.
        extraction_status: m.isBulk ? "skipped" : "pending",
      })),
    )
    .select("id, sent_at, body_text, from_name, from_email");
  if (error) throw error;

  for (const row of inserted ?? []) {
    await indexItem({
      source: "messages",
      sourceId: row.id,
      businessId,
      occurredAt: row.sent_at,
      text: `Email: ${parsed[0].subject ?? "(no subject)"}\nFrom: ${row.from_name ?? ""} <${row.from_email ?? ""}>\n\n${row.body_text ?? ""}`,
    });
  }
  return fresh.length;
}

async function listThreadIds(gmail: gmail_v1.Gmail, q: string, max: number): Promise<string[]> {
  const ids = new Set<string>();
  let pageToken: string | undefined;
  do {
    const { data } = await gmail.users.threads.list({ userId: "me", q, maxResults: 100, pageToken });
    for (const t of data.threads ?? []) if (t.id) ids.add(t.id);
    pageToken = data.nextPageToken ?? undefined;
  } while (pageToken && ids.size < max);
  return [...ids].slice(0, max);
}

/** Thread ids touched since the stored history id, or null if Google says that id is too old. */
async function changedThreadIds(gmail: gmail_v1.Gmail, startHistoryId: string) {
  const ids = new Set<string>();
  let pageToken: string | undefined;
  let latest = startHistoryId;
  try {
    do {
      const { data } = await gmail.users.history.list({
        userId: "me",
        startHistoryId,
        historyTypes: ["messageAdded"],
        pageToken,
      });
      for (const h of data.history ?? [])
        for (const m of h.messagesAdded ?? []) if (m.message?.threadId) ids.add(m.message.threadId);
      if (data.historyId) latest = data.historyId;
      pageToken = data.nextPageToken ?? undefined;
    } while (pageToken);
  } catch (err) {
    if ((err as { code?: number }).code === 404) return null;
    throw err;
  }
  return { ids: [...ids], latest };
}

export type GmailSyncResult = { accountId: string; threads: number; newMessages: number; mode: string };

/**
 * Brings one Gmail account up to date.
 * First run: the last 14 days (minus promotions/social). After that: only what changed,
 * using Gmail's history id. If the id has expired, catches up on the last 2 days.
 */
export async function syncGmailAccount(accountId: string): Promise<GmailSyncResult> {
  const db = adminClient();
  const account = await loadAccount(accountId);
  try {
    const gmail = google.gmail({ version: "v1", auth: await clientForAccount(accountId) });

    if (!account.send_as.length) {
      const { data } = await gmail.users.settings.sendAs.list({ userId: "me" });
      account.send_as = (data.sendAs ?? []).map((s) => s.sendAsEmail!.toLowerCase()).filter(Boolean);
      await db.from("connected_accounts").update({ send_as: account.send_as }).eq("id", accountId);
    }

    let threadIds: string[];
    let mode: string;
    let nextHistoryId: string;
    const changes = account.gmail_history_id ? await changedThreadIds(gmail, account.gmail_history_id) : null;
    if (changes) {
      threadIds = changes.ids;
      nextHistoryId = changes.latest;
      mode = "incremental";
    } else {
      const { data: profile } = await gmail.users.getProfile({ userId: "me" });
      nextHistoryId = profile.historyId!;
      const q = account.gmail_history_id ? "newer_than:2d -in:chats" : BACKFILL_QUERY;
      threadIds = await listThreadIds(gmail, q, account.gmail_history_id ? MAX_THREADS_PER_RUN : 200);
      mode = account.gmail_history_id ? "catch-up" : "backfill";
    }

    // Process at most MAX_THREADS_PER_RUN; on overflow, keep the old cursor so the next run continues.
    const batch = threadIds.slice(0, MAX_THREADS_PER_RUN);
    const overflow = threadIds.length > batch.length;
    let newMessages = 0;
    for (const id of batch) newMessages += await syncThread(gmail, account, id);

    await db
      .from("connected_accounts")
      .update({
        gmail_history_id: overflow && mode === "incremental" ? account.gmail_history_id : nextHistoryId,
        last_synced_at: new Date().toISOString(),
        last_error: null,
        status: "active",
      })
      .eq("id", accountId);
    return { accountId, threads: batch.length, newMessages, mode };
  } catch (err) {
    await db
      .from("connected_accounts")
      .update({
        last_error: String((err as Error).message ?? err).slice(0, 500),
        status: isAuthRevoked(err) ? "needs_reauth" : "active",
      })
      .eq("id", accountId);
    throw err;
  }
}

/** Starts or renews Gmail push notifications (they lapse after 7 days; the daily job renews). */
export async function renewGmailWatch(accountId: string) {
  const topic = env.gmailPubsubTopic();
  if (!topic) return null;
  const gmail = google.gmail({ version: "v1", auth: await clientForAccount(accountId) });
  const { data } = await gmail.users.watch({
    userId: "me",
    requestBody: { topicName: topic, labelIds: ["INBOX", "SENT"], labelFilterBehavior: "include" },
  });
  await adminClient()
    .from("connected_accounts")
    .update({ gmail_watch_expires_at: data.expiration ? new Date(Number(data.expiration)).toISOString() : null })
    .eq("id", accountId);
  return data;
}
