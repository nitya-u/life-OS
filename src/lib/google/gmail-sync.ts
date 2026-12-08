import "server-only";
import { google, type gmail_v1 } from "googleapis";
import { adminClient } from "../supabase/admin";
import { ownDomains, storeConversation } from "../capture/store";
import { env } from "../env";
import { clientForAccount, isAuthRevoked } from "./oauth";
import { parseMessage } from "./gmail-parse";

type Account = {
  id: string;
  external_account_id: string; // the account's email
  business_id: string | null;
  gmail_history_id: string | null;
  gmail_pending_threads: string[];
  send_as: string[];
};

const BACKFILL_QUERY = "newer_than:7d -in:chats -category:promotions -category:social";
const MAX_THREADS_PER_RUN = 60; // keeps one run inside a serverless time limit

async function loadAccount(accountId: string): Promise<Account> {
  const { data, error } = await adminClient()
    .from("connected_accounts")
    .select("id, external_account_id, business_id, gmail_history_id, gmail_pending_threads, send_as")
    .eq("id", accountId)
    .single();
  if (error) throw error;
  return data as Account;
}

function isQuotaError(err: unknown) {
  const e = err as { code?: number; status?: number; message?: string };
  const code = e.code ?? e.status;
  return code === 429 || ((code === 403 || code === undefined) && /quota|rate ?limit/i.test(e.message ?? ""));
}

function isNotFound(err: unknown) {
  const e = err as { code?: number; status?: number };
  return (e.code ?? e.status) === 404;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Retries Gmail calls that hit the per-user quota, backing off for up to ~25s in total. */
async function withBackoff<T>(fn: () => Promise<T>): Promise<T> {
  const waits = [2000, 6000, 15000];
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (!isQuotaError(err) || i >= waits.length) throw err;
      await sleep(waits[i]);
    }
  }
}

/** Fetches a full thread and stores any messages we haven't seen. Returns the count of new messages. */
async function syncThread(gmail: gmail_v1.Gmail, account: Account, threadId: string, domains: string[]): Promise<number> {
  const { data: thread } = await withBackoff(() => gmail.users.threads.get({ userId: "me", id: threadId, format: "full" }));
  const parsed = (thread.messages ?? []).map((m) => parseMessage(m, domains));
  return storeConversation(account, "gmail", threadId, parsed, { replaceParticipants: true });
}

async function listThreadIds(gmail: gmail_v1.Gmail, q: string, max: number): Promise<string[]> {
  const ids = new Set<string>();
  let pageToken: string | undefined;
  do {
    const { data } = await withBackoff(() => gmail.users.threads.list({ userId: "me", q, maxResults: 100, pageToken }));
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
      const { data } = await withBackoff(() =>
        gmail.users.history.list({ userId: "me", startHistoryId, historyTypes: ["messageAdded"], pageToken }),
      );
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

export type GmailSyncResult =
  | { accountId: string; threads: number; newMessages: number; mode: string; complete: boolean }
  | { accountId: string; skipped: "already-running" };

const LOCK_MS = 6 * 60 * 1000; // longer than one serverless run (300s)

/** Takes the account's sync lock, or returns false if another run holds it. */
async function acquireLock(accountId: string): Promise<boolean> {
  const now = new Date();
  const { data } = await adminClient()
    .from("connected_accounts")
    .update({ sync_locked_until: new Date(now.getTime() + LOCK_MS).toISOString() })
    .eq("id", accountId)
    .or(`sync_locked_until.is.null,sync_locked_until.lt.${now.toISOString()}`)
    .select("id");
  return !!data?.length;
}

async function releaseLock(accountId: string) {
  await adminClient().from("connected_accounts").update({ sync_locked_until: null }).eq("id", accountId);
}

/** Of the given Gmail thread ids, those already stored for this account. */
async function storedThreadIds(accountId: string, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const { data } = await adminClient()
    .from("threads")
    .select("external_id")
    .eq("source", "gmail")
    .eq("account_id", accountId)
    .in("external_id", ids);
  return new Set((data ?? []).map((r) => r.external_id as string));
}

/**
 * Brings one Gmail account up to date.
 * First run: the last 14 days (minus promotions/social). After that: only what changed,
 * using Gmail's history id. If the id has expired, catches up on the last 2 days.
 */
export async function syncGmailAccount(accountId: string): Promise<GmailSyncResult> {
  if (!(await acquireLock(accountId))) return { accountId, skipped: "already-running" };
  try {
    return await syncGmailLocked(accountId);
  } finally {
    await releaseLock(accountId);
  }
}

async function syncGmailLocked(accountId: string): Promise<GmailSyncResult> {
  const db = adminClient();
  const account = await loadAccount(accountId);
  try {
    const gmail = google.gmail({ version: "v1", auth: await clientForAccount(accountId) });

    if (!account.send_as.length) {
      const { data } = await withBackoff(() => gmail.users.settings.sendAs.list({ userId: "me" }));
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
      const { data: profile } = await withBackoff(() => gmail.users.getProfile({ userId: "me" }));
      nextHistoryId = profile.historyId!;
      const q = account.gmail_history_id ? "newer_than:2d -in:chats" : BACKFILL_QUERY;
      threadIds = await listThreadIds(gmail, q, account.gmail_history_id ? MAX_THREADS_PER_RUN : 200);
      mode = account.gmail_history_id ? "catch-up" : "backfill";
      // A backfill can span several runs: skip threads an earlier run already stored.
      // (Not for catch-up, where a stored thread may have new replies.)
      if (mode === "backfill") {
        const stored = await storedThreadIds(accountId, threadIds);
        threadIds = threadIds.filter((id) => !stored.has(id));
      }
    }

    // Threads a previous run couldn't get to go first. The cursor always moves forward and
    // whatever is left (overflow or quota) is queued, so a big burst of mail can't make every
    // run redo the same first batch forever.
    threadIds = [...new Set([...(account.gmail_pending_threads ?? []), ...threadIds])];
    const batch = threadIds.slice(0, MAX_THREADS_PER_RUN);
    const domains = await ownDomains();
    let newMessages = 0;
    let done = 0;
    let quotaHit: string | null = null;
    for (const id of batch) {
      try {
        newMessages += await syncThread(gmail, account, id, domains);
        done++;
      } catch (err) {
        // A thread can vanish between the history listing and the fetch (a draft that got sent
        // or discarded, a deleted email). Skip it rather than failing the whole run forever.
        if (isNotFound(err)) {
          done++;
          continue;
        }
        if (!isQuotaError(err)) throw err;
        quotaHit = String((err as Error).message ?? err).slice(0, 500);
        break;
      }
    }
    const remaining = threadIds.slice(done);
    const complete = remaining.length === 0;

    await db
      .from("connected_accounts")
      .update({
        gmail_history_id: nextHistoryId,
        gmail_pending_threads: remaining,
        last_synced_at: new Date().toISOString(),
        last_error: quotaHit ? `Paused on Gmail quota, resumes next run: ${quotaHit}` : null,
        status: "active",
      })
      .eq("id", accountId);
    return { accountId, threads: done, newMessages, mode, complete };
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
