import "server-only";
import { adminClient } from "../supabase/admin";
import { syncGmailAccount, renewGmailWatch } from "../google/gmail-sync";
import { syncCalendarAccount } from "../google/calendar-sync";
import { extractPending } from "../brain/extract";
import { embedPending } from "../search-index";

async function logRun<T>(job: string, accountId: string | null, fn: () => Promise<T>): Promise<T | { error: string }> {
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

async function activeGoogleAccounts(): Promise<string[]> {
  const { data } = await adminClient()
    .from("connected_accounts")
    .select("id")
    .eq("provider", "google")
    .eq("status", "active");
  return (data ?? []).map((a) => a.id);
}

/** Capture everything new, then turn it into tasks and make it searchable. */
export async function runSync(opts: { accountIds?: string[]; calendars?: boolean } = {}) {
  const ids = opts.accountIds ?? (await activeGoogleAccounts());
  const gmail = await Promise.all(ids.map((id) => logRun("gmail", id, () => syncGmailAccount(id))));
  const calendar =
    opts.calendars === false ? [] : await Promise.all(ids.map((id) => logRun("calendar", id, () => syncCalendarAccount(id))));
  const extraction = await logRun("extract", null, () => extractPending());
  const embedded = await logRun("embed", null, () => embedPending());
  return { gmail, calendar, extraction, embedded };
}

/** Once a day: renew Gmail push watches (they lapse after 7 days) and do a full pass. */
export async function runDaily() {
  const ids = await activeGoogleAccounts();
  const watches = await Promise.all(ids.map((id) => logRun("gmail-watch", id, () => renewGmailWatch(id))));
  const sync = await runSync({ accountIds: ids });
  return { watches, sync };
}
