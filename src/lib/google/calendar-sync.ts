import "server-only";
import { google, type calendar_v3 } from "googleapis";
import { adminClient } from "../supabase/admin";
import { redactSensitive } from "../redact";
import { clientForAccount, isAuthRevoked } from "./oauth";

const WORKOUT = /\b(gym|workout|work out|run|running|yoga|pilates|swim|training|strength|hiit|spin|cycle|walk|tennis|badminton|padel)\b/i;
const FOCUS = /\b(focus|deep work|heads? down|no meetings)\b/i;

export function classifyEvent(e: Pick<calendar_v3.Schema$Event, "summary" | "attendees" | "eventType" | "extendedProperties">) {
  const title = e.summary ?? "";
  if (e.extendedProperties?.private?.haven_task) return "focus" as const; // a task Nitya time-blocked in Haven
  if (WORKOUT.test(title)) return "workout" as const;
  if (e.eventType === "focusTime" || FOCUS.test(title)) return "focus" as const;
  if ((e.attendees?.filter((a) => !a.self).length ?? 0) > 0) return "meeting" as const;
  return "personal" as const;
}

function toRow(calendarId: string, businessId: string | null, e: calendar_v3.Schema$Event) {
  const allDay = !!e.start?.date && !e.start?.dateTime;
  return {
    calendar_id: calendarId,
    external_event_id: e.id!,
    title: redactSensitive(e.summary ?? null),
    starts_at: e.start?.dateTime ?? (e.start?.date ? `${e.start.date}T00:00:00+05:30` : null),
    ends_at: e.end?.dateTime ?? (e.end?.date ? `${e.end.date}T00:00:00+05:30` : null),
    all_day: allDay,
    location: e.location ?? null,
    attendees: (e.attendees ?? []).map((a) => ({ email: a.email, name: a.displayName ?? null, response: a.responseStatus, self: !!a.self, ...(a.organizer ? { organizer: true } : {}) })),
    status: e.status ?? null,
    kind: classifyEvent(e),
    business_id: businessId,
    updated_at: new Date().toISOString(),
  };
}

/**
 * Syncs one Google account's calendars. The first run pulls 7 days back and everything ahead;
 * later runs use Google's sync token and only fetch changes.
 */
export async function syncCalendarAccount(accountId: string) {
  const db = adminClient();
  const { data: account } = await db
    .from("connected_accounts")
    .select("id, business_id")
    .eq("id", accountId)
    .single();
  if (!account) throw new Error(`Unknown account ${accountId}`);

  try {
    const cal = google.calendar({ version: "v3", auth: await clientForAccount(accountId) });

    // Refresh the calendar list. Calendars you own are included by default; subscribed ones are not.
    const { data: list } = await cal.calendarList.list({ minAccessRole: "reader" });
    for (const c of list.items ?? []) {
      await db.from("calendars").upsert(
        {
          account_id: accountId,
          external_calendar_id: c.id!,
          summary: c.summaryOverride ?? c.summary ?? c.id,
          is_primary: !!c.primary,
          included: c.accessRole === "owner",
        },
        { onConflict: "account_id,external_calendar_id", ignoreDuplicates: true },
      );
    }

    const { data: calendars } = await db
      .from("calendars")
      .select("id, external_calendar_id, sync_token")
      .eq("account_id", accountId)
      .eq("included", true);

    let changed = 0;
    for (const c of calendars ?? []) {
      let syncToken = c.sync_token as string | null;
      let pageToken: string | undefined;
      let nextSyncToken: string | null = null;
      for (;;) {
        let data: calendar_v3.Schema$Events;
        try {
          ({ data } = await cal.events.list({
            calendarId: c.external_calendar_id,
            singleEvents: true,
            maxResults: 250,
            pageToken,
            ...(syncToken
              ? { syncToken }
              : { timeMin: new Date(Date.now() - 7 * 86_400_000).toISOString(), showDeleted: false }),
          }));
        } catch (err) {
          if ((err as { code?: number }).code === 410 && syncToken) {
            syncToken = null; // token expired: start a full sync
            pageToken = undefined;
            continue;
          }
          throw err;
        }
        const live = (data.items ?? []).filter((e) => e.status !== "cancelled");
        const gone = (data.items ?? []).filter((e) => e.status === "cancelled").map((e) => e.id!);
        if (live.length) {
          const { error } = await db
            .from("calendar_events")
            .upsert(live.map((e) => toRow(c.id, account.business_id, e)), { onConflict: "calendar_id,external_event_id" });
          if (error) throw error;
        }
        if (gone.length) await db.from("calendar_events").delete().eq("calendar_id", c.id).in("external_event_id", gone);
        changed += live.length + gone.length;
        pageToken = data.nextPageToken ?? undefined;
        nextSyncToken = data.nextSyncToken ?? nextSyncToken;
        if (!pageToken) break;
      }
      if (nextSyncToken) await db.from("calendars").update({ sync_token: nextSyncToken }).eq("id", c.id);
    }
    return { accountId, calendars: calendars?.length ?? 0, changed };
  } catch (err) {
    if (isAuthRevoked(err)) {
      await db.from("connected_accounts").update({ status: "needs_reauth", last_error: String(err) }).eq("id", accountId);
    }
    throw err;
  }
}
