import "server-only";
import { adminClient } from "../supabase/admin";
import { redactSensitive } from "../redact";
import { classifyEvent } from "../google/calendar-sync";
import { graph, GraphError } from "./graph";

type GraphEvent = {
  id: string;
  subject?: string;
  start?: { dateTime: string; timeZone: string };
  end?: { dateTime: string; timeZone: string };
  isAllDay?: boolean;
  isCancelled?: boolean;
  location?: { displayName?: string };
  showAs?: string;
  attendees?: { emailAddress?: { address?: string; name?: string }; status?: { response?: string } }[];
  "@removed"?: unknown;
};
type DeltaPage = { value: GraphEvent[]; "@odata.nextLink"?: string; "@odata.deltaLink"?: string };

// Graph returns times in UTC unless asked otherwise.
const utc = (t?: { dateTime: string }) => (t?.dateTime ? new Date(t.dateTime.endsWith("Z") ? t.dateTime : `${t.dateTime}Z`).toISOString() : null);

/** Syncs the signed-in user's Outlook calendar: 7 days back to 120 days ahead, then changes only. */
export async function syncOutlookCalendar(accountId: string) {
  const db = adminClient();
  const { data: account } = await db
    .from("connected_accounts")
    .select("id, business_id, mailbox_type, external_account_id")
    .eq("id", accountId)
    .single();
  if (!account) throw new Error(`Unknown account ${accountId}`);
  if (account.mailbox_type === "shared") return { accountId, skipped: "shared mailbox" };

  const { data: cal } = await db
    .from("calendars")
    .upsert(
      { account_id: accountId, external_calendar_id: "primary", summary: account.external_account_id, is_primary: true, included: true },
      { onConflict: "account_id,external_calendar_id", ignoreDuplicates: false },
    )
    .select("id, sync_token")
    .single();
  if (!cal) throw new Error("Could not create calendar row");

  const start = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const end = new Date(Date.now() + 120 * 86_400_000).toISOString();
  let url: string | undefined = cal.sync_token ?? `/me/calendarView/delta?startDateTime=${start}&endDateTime=${end}`;
  let deltaLink: string | null = null;
  let changed = 0;

  while (url) {
    let page: DeltaPage;
    try {
      page = await graph<DeltaPage>(accountId, url, { headers: { Prefer: "odata.maxpagesize=100" } });
    } catch (err) {
      if (err instanceof GraphError && err.status === 410 && url === cal.sync_token) {
        url = `/me/calendarView/delta?startDateTime=${start}&endDateTime=${end}`;
        cal.sync_token = null;
        continue;
      }
      throw err;
    }
    const gone = page.value.filter((e) => e["@removed"] || e.isCancelled).map((e) => e.id);
    const live = page.value.filter((e) => !e["@removed"] && !e.isCancelled);
    if (live.length) {
      const { error } = await db.from("calendar_events").upsert(
        live.map((e) => ({
          calendar_id: cal.id,
          external_event_id: e.id,
          title: redactSensitive(e.subject ?? null),
          starts_at: utc(e.start),
          ends_at: utc(e.end),
          all_day: !!e.isAllDay,
          location: e.location?.displayName ?? null,
          attendees: (e.attendees ?? []).map((a) => ({ email: a.emailAddress?.address, name: a.emailAddress?.name ?? null, response: a.status?.response })),
          status: e.showAs ?? null,
          kind: classifyEvent({
            summary: e.subject,
            attendees: (e.attendees ?? []).map(() => ({ self: false })),
          }),
          business_id: account.business_id,
          updated_at: new Date().toISOString(),
        })),
        { onConflict: "calendar_id,external_event_id" },
      );
      if (error) throw error;
    }
    if (gone.length) await db.from("calendar_events").delete().eq("calendar_id", cal.id).in("external_event_id", gone);
    changed += page.value.length;
    url = page["@odata.nextLink"];
    deltaLink = page["@odata.deltaLink"] ?? deltaLink;
  }
  if (deltaLink) await db.from("calendars").update({ sync_token: deltaLink }).eq("id", cal.id);
  return { accountId, changed };
}
