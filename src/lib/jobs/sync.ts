import "server-only";
import { adminClient } from "../supabase/admin";
import { syncGmailAccount, renewGmailWatch } from "../google/gmail-sync";
import { syncCalendarAccount } from "../google/calendar-sync";
import { ensureCalendarWatches } from "../google/calendar-watch";
import { syncOutlookAccount } from "../microsoft/outlook-sync";
import { syncOutlookCalendar } from "../microsoft/outlook-calendar-sync";
import { renewOutlookSubscriptions } from "../microsoft/subscriptions";
import { extractPending } from "../brain/extract";
import { embedPending } from "../search-index";
import { settleOwedReplies } from "../life/replies";
import { reflowSchedule } from "../life/reflow-run";
import { getState, setState } from "../connectors/store";

export async function logRun<T>(job: string, accountId: string | null, fn: () => Promise<T>): Promise<T | { error: string }> {
  const db = adminClient();
  const { data: run } = await db.from("sync_runs").insert({ job, account_id: accountId }).select("id").single();
  try {
    const result = await fn();
    await db.from("sync_runs").update({ finished_at: new Date().toISOString(), ok: true, detail: result as object }).eq("id", run!.id);
    return result;
  } catch (err) {
    const error = String((err as Error).message ?? err).slice(0, 500);
    await db.from("sync_runs").update({ finished_at: new Date().toISOString(), ok: false, detail: { error } }).eq("id", run!.id);
    return { error };
  }
}

type Acct = { id: string; provider: "google" | "microsoft" };

async function activeMailAccounts(ids?: string[]): Promise<Acct[]> {
  let q = adminClient()
    .from("connected_accounts")
    .select("id, provider")
    .in("provider", ["google", "microsoft"])
    .eq("status", "active");
  if (ids) q = q.in("id", ids);
  const { data } = await q;
  return (data ?? []) as Acct[];
}

/** Capture everything new, then turn it into tasks and make it searchable. */
export async function runSync(opts: { accountIds?: string[]; calendars?: boolean } = {}) {
  const accounts = await activeMailAccounts(opts.accountIds);
  const mail = await Promise.all(
    accounts.map((a) =>
      a.provider === "google"
        ? logRun("gmail", a.id, () => syncGmailAccount(a.id))
        : logRun("outlook", a.id, () => syncOutlookAccount(a.id)),
    ),
  );
  const calendar =
    opts.calendars === false
      ? []
      : await Promise.all(
          accounts.map((a) =>
            a.provider === "google"
              ? logRun("calendar", a.id, () => googleCalendarPass(a.id))
              : logRun("outlook-calendar", a.id, () => syncOutlookCalendar(a.id)),
          ),
        );
  // Calendars just changed: move any Martha block a meeting now sits on.
  const reflowed = opts.calendars === false ? null : await logRun("reflow", null, () => reflowSchedule());
  const extraction = await logRun("extract", null, () => extractPending());
  // After extraction, so a thread it just marked "needs reply" is checked against replies sent elsewhere.
  const replies = await logRun("replies", null, () => settleOwedReplies());
  const embedded = await logRun("embed", null, () => embedPending());
  return { mail, calendar, reflowed, extraction, replies, embedded };
}

/** Pull one Google account's calendar changes, then keep its push channels alive. */
async function googleCalendarPass(accountId: string) {
  const synced = await syncCalendarAccount(accountId);
  // A watch failure must not hide a good sync: the 15-minute pass still covers that calendar.
  const watch = await ensureCalendarWatches(accountId).catch((e) => ({ error: String((e as Error).message ?? e).slice(0, 200) }));
  return { ...synced, watch };
}

/**
 * A calendar push arrived (Google or Outlook): sync that account's calendars and move any Martha
 * block a meeting now sits on. Google sends several pings for one edit (one per calendar, sometimes
 * more), so pings during a run are folded into one more pass at the end instead of parallel runs.
 */
export async function runCalendarSync(accountId: string, provider: "google" | "microsoft" = "google") {
  const key = `calendar.push.${accountId}`;
  const lock = await getState<{ at: number; again?: boolean }>(key);
  if (lock?.at && Date.now() - lock.at < 120_000) {
    await setState(key, { ...lock, again: true });
    return { queued: true };
  }
  const results: unknown[] = [];
  try {
    for (let pass = 0; pass < 3; pass++) {
      await setState(key, { at: Date.now(), again: false });
      results.push(
        provider === "google"
          ? await logRun("calendar", accountId, () => syncCalendarAccount(accountId))
          : await logRun("outlook-calendar", accountId, () => syncOutlookCalendar(accountId)),
      );
      results.push(await logRun("reflow", null, () => reflowSchedule()));
      if (!(await getState<{ again?: boolean }>(key))?.again) break;
    }
  } finally {
    await setState(key, { at: 0 });
  }
  return results;
}

/** Once a day: renew push subscriptions (Gmail lapses after 7 days, Outlook after 3 here) and do a full pass. */
export async function runDaily() {
  const accounts = await activeMailAccounts();
  const watches = await Promise.all(
    accounts.map((a) =>
      a.provider === "google"
        ? logRun("gmail-watch", a.id, () => renewGmailWatch(a.id))
        : logRun("outlook-subscribe", a.id, () => renewOutlookSubscriptions(a.id)),
    ),
  );
  const sync = await runSync({ accountIds: accounts.map((a) => a.id) });
  return { watches, sync };
}
