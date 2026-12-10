import "server-only";
import { google } from "googleapis";
import { adminClient } from "@/lib/supabase/admin";
import { clientForAccount } from "@/lib/google/oauth";
import { LANE_SHORT, isLane } from "./lanes";

/**
 * Puts an approved week plan's blocks on Nitya's personal Google calendar (the account
 * mapped to the Personal business, else the first Google account). Idempotent: blocks
 * that already have an event are updated, not duplicated.
 */
export async function pushPlanToCalendar(planId: string) {
  const db = adminClient();
  const account = await planCalendarAccount();
  if (!account) throw new Error("Connect a Google account first.");
  const cal = google.calendar({ version: "v3", auth: await clientForAccount(account.id) });
  const { data: blocks } = await db.from("plan_blocks").select("id, starts_at, ends_at, lane, title, reason, google_event_id").eq("plan_id", planId).eq("parked", false);
  let n = 0;
  for (const b of blocks ?? []) {
    const body = {
      summary: b.title,
      description: `${isLane(b.lane) ? LANE_SHORT[b.lane] : ""} · planned by Martha in Haven${b.reason ? `\n${b.reason}` : ""}`,
      start: { dateTime: b.starts_at, timeZone: "Asia/Kolkata" },
      end: { dateTime: b.ends_at, timeZone: "Asia/Kolkata" },
      colorId: b.lane === "fitness" ? "2" : b.lane === "family" ? "4" : b.lane === "goal" ? "5" : "8",
      transparency: b.lane === "team" ? "transparent" : "opaque",
      reminders: { useDefault: false, overrides: [] },
      extendedProperties: { private: { haven_block: b.id } },
    };
    if (b.google_event_id) {
      await cal.events.patch({ calendarId: "primary", eventId: b.google_event_id, requestBody: body }).catch(() => null);
    } else {
      const { data } = await cal.events.insert({ calendarId: "primary", requestBody: body });
      if (data.id) await db.from("plan_blocks").update({ google_event_id: data.id }).eq("id", b.id);
    }
    n++;
  }
  return n;
}

/** The Google account week-plan blocks are written to: the Personal one, else the first. */
export async function planCalendarAccount() {
  const { data: accounts } = await adminClient().from("connected_accounts").select("id, external_account_id, status, businesses(slug)").eq("provider", "google").eq("status", "active");
  const list = (accounts ?? []) as unknown as { id: string; external_account_id: string; businesses: { slug: string } | null }[];
  return list.find((a) => a.businesses?.slug === "personal") ?? list[0] ?? null;
}
