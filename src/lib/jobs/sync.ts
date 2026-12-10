import "server-only";
import { adminClient } from "../supabase/admin";
import { syncGmailAccount, renewGmailWatch } from "../google/gmail-sync";
import { syncCalendarAccount } from "../google/calendar-sync";
import { syncOutlookAccount } from "../microsoft/outlook-sync";
import { syncOutlookCalendar } from "../microsoft/outlook-calendar-sync";
import { renewOutlookSubscriptions } from "../microsoft/subscriptions";
import { extractPending } from "../brain/extract";
import { embedPending } from "../search-index";
import { settleOwedReplies } from "../life/replies";
import { reflowSchedule } from "../life/reflow-run";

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
              ? logRun("calendar", a.id, () => syncCalendarAccount(a.id))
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
