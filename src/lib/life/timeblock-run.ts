import "server-only";
import { randomUUID } from "node:crypto";
import { google } from "googleapis";
import { adminClient } from "@/lib/supabase/admin";
import { clientForAccount } from "@/lib/google/oauth";
import { graph } from "@/lib/microsoft/graph";
import { score, type TaskItem } from "./data";
import { addDays, weekStartIST } from "./format";
import { guessLane, type Lane } from "./lanes";
import { DEFAULT_BLOCK_OPTIONS, planBlocks, type Span } from "./timeblock";

type Acct = { id: string; provider: "google" | "microsoft"; external_account_id: string; business_id: string | null; businesses: { slug: string } | null };
type TaskRow = {
  id: string;
  title: string;
  details: string | null;
  priority: number;
  due_at: string | null;
  lane: string | null;
  category: string | null;
  owner: string;
  blocking_others: boolean;
  waiting_since: string | null;
  quest_id: string | null;
  income_estimate: number | null;
  external_id: string | null;
  source: string | null;
  business_id: string | null;
  created_at: string;
  businesses: { slug: string; name: string } | null;
};

export type ScheduleResult = {
  batchId: string | null;
  placed: { taskId: string; title: string; starts_at: string; ends_at: string; part: number; parts: number; late: boolean; calendar: string }[];
  unplaced: { taskId: string; title: string; minutes: number; reason: string }[];
  failed: { taskId: string; title: string; error: string }[];
};

const isGmail = (email: string) => /@(gmail|googlemail)\.com$/i.test(email);

/** The calendar a task's blocks go on: its business's account (work domain over gmail), else personal. */
export function pickAccount(accounts: Acct[], businessId: string | null): Acct | null {
  const rank = (a: Acct) => (a.provider === "google" ? 0 : 1) + (isGmail(a.external_account_id) ? 2 : 0) + (/^contact@/i.test(a.external_account_id) ? 1 : 0);
  const sorted = [...accounts].sort((a, b) => rank(a) - rank(b));
  return (businessId && sorted.find((a) => a.business_id === businessId)) || sorted.find((a) => a.businesses?.slug === "personal") || sorted[0] || null;
}

const COLOR: Record<Lane, string> = { team: "9", goal: "5", fitness: "2", family: "4", admin: "8" };

/**
 * Time-blocks tasks: ranks them the way Haven ranks everything, finds free slots from now
 * to the end of next week around every synced calendar and Martha's week plan, then writes
 * one event per session to the task's business calendar.
 */
export async function scheduleTasks(items: { id: string; minutes: number }[], opts: { weekends?: boolean } = {}): Promise<ScheduleResult> {
  const db = adminClient();
  const wanted = new Map(items.filter((i) => i.minutes >= 5).map((i) => [i.id, Math.min(8 * 60, Math.round(i.minutes))]));
  const result: ScheduleResult = { batchId: null, placed: [], unplaced: [], failed: [] };
  if (!wanted.size) return result;

  const now = Date.now();
  const lastDay = addDays(weekStartIST(), 13); // through Sunday of next week
  const horizonEnd = new Date(Date.parse(`${addDays(lastDay, 1)}T00:00:00+05:30`)).toISOString();
  const nowIso = new Date(now).toISOString();

  const [{ data: tasks }, { data: accts }, { data: events }, { data: plans }, { data: ideal }, { data: existing }] = await Promise.all([
    db.from("tasks").select("id, title, details, priority, due_at, lane, category, owner, blocking_others, waiting_since, quest_id, income_estimate, external_id, source, business_id, created_at, businesses(slug, name)").in("id", [...wanted.keys()]),
    db.from("connected_accounts").select("id, provider, external_account_id, business_id, businesses(slug)").eq("status", "active").in("provider", ["google", "microsoft"]),
    db.from("calendar_events").select("starts_at, ends_at, all_day, status, calendars!inner(included)").eq("calendars.included", true).lt("starts_at", horizonEnd).gt("ends_at", nowIso).neq("status", "cancelled").limit(1000),
    db.from("week_plans").select("id").in("week_start", [weekStartIST(), addDays(weekStartIST(), 7)]).neq("status", "superseded"),
    db.from("settings").select("value").eq("key", "ideal_week").maybeSingle(),
    db.from("task_blocks").select("task_id, starts_at, ends_at").gt("ends_at", nowIso),
  ]);

  // Martha's latest plan per week: its blocks (gym, family, focus) are protected too.
  const planIds = (plans ?? []).map((p) => p.id);
  const { data: planBlocks_ } = planIds.length ? await db.from("plan_blocks").select("starts_at, ends_at, google_event_id").in("plan_id", planIds).eq("parked", false).gt("ends_at", nowIso) : { data: [] };

  const busy: Span[] = [
    ...(events ?? []).filter((e) => !e.all_day && e.starts_at && e.ends_at).map((e) => ({ start: Date.parse(e.starts_at!), end: Date.parse(e.ends_at!) })),
    ...(planBlocks_ ?? []).filter((b) => !b.google_event_id).map((b) => ({ start: Date.parse(b.starts_at), end: Date.parse(b.ends_at) })),
    ...(existing ?? []).map((b) => ({ start: Date.parse(b.starts_at), end: Date.parse(b.ends_at) })),
  ];

  const iw = (ideal?.value ?? {}) as { work_start?: string; work_end?: string };
  const hhmm = (v: unknown, d: string) => (typeof v === "string" && /^\d{1,2}:\d{2}$/.test(v) ? v : d);

  const rows = (tasks ?? []) as unknown as TaskRow[];
  const asItem = (t: TaskRow) =>
    ({ ...t, lane: guessLane({ lane: t.lane, category: t.category, owner: t.owner, blocking_others: t.blocking_others, business_slug: t.businesses?.slug, title: t.title }) }) as unknown as TaskItem;
  const ranked = [...rows].sort((a, b) => score(asItem(b), now) - score(asItem(a), now));

  const plan = planBlocks(
    ranked.map((t) => ({ id: t.id, minutes: wanted.get(t.id)!, dueAt: t.due_at ? Date.parse(t.due_at) : null })),
    busy,
    { ...DEFAULT_BLOCK_OPTIONS, now, lastDay, weekends: !!opts.weekends, workStart: hhmm(iw.work_start, DEFAULT_BLOCK_OPTIONS.workStart), workEnd: hhmm(iw.work_end, DEFAULT_BLOCK_OPTIONS.workEnd) },
  );

  // Remember the minutes Nitya chose, whether or not they fit.
  await Promise.all([...wanted].map(([id, m]) => db.from("tasks").update({ planned_min: m }).eq("id", id)));

  const byId = new Map(rows.map((t) => [t.id, t]));
  for (const u of plan.unplaced) result.unplaced.push({ taskId: u.id, title: byId.get(u.id)?.title ?? "", minutes: u.minutes, reason: u.reason });
  if (!plan.placed.length) return result;

  const accounts = (accts ?? []) as unknown as Acct[];
  const { data: cals } = await db.from("calendars").select("id, account_id, external_calendar_id, is_primary").eq("is_primary", true);
  const batchId = randomUUID();
  result.batchId = batchId;

  for (const p of plan.placed) {
    const t = byId.get(p.id)!;
    const acct = pickAccount(accounts, t.business_id);
    if (!acct) {
      result.failed.push({ taskId: t.id, title: t.title, error: "No calendar connected" });
      continue;
    }
    const lane = asItem(t).lane;
    const title = p.parts > 1 ? `${t.title} (${p.part}/${p.parts})` : t.title;
    const link = t.external_id ? `https://app.clickup.com/t/${t.external_id}` : null;
    const desc = ["Time-blocked in Haven.", link ? `ClickUp: ${link}` : null, t.details ? `\n${t.details.slice(0, 800)}` : null].filter(Boolean).join("\n");
    const startIso = new Date(p.start).toISOString();
    const endIso = new Date(p.end).toISOString();
    try {
      let eventId: string | null = null;
      if (acct.provider === "google") {
        const cal = google.calendar({ version: "v3", auth: await clientForAccount(acct.id) });
        const { data } = await cal.events.insert({
          calendarId: "primary",
          sendUpdates: "none",
          requestBody: {
            summary: title,
            description: desc,
            start: { dateTime: startIso, timeZone: "Asia/Kolkata" },
            end: { dateTime: endIso, timeZone: "Asia/Kolkata" },
            colorId: COLOR[lane],
            transparency: "opaque",
            extendedProperties: { private: { haven_task: t.id, haven_batch: batchId } },
          },
        });
        eventId = data.id ?? null;
      } else {
        const ist = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3600_000).toISOString().slice(0, 19);
        const data = await graph<{ id: string }>(acct.id, "/me/events", {
          method: "POST",
          body: { subject: title, body: { contentType: "text", content: desc }, start: { dateTime: ist(startIso), timeZone: "India Standard Time" }, end: { dateTime: ist(endIso), timeZone: "India Standard Time" }, showAs: "busy", isReminderOn: true, reminderMinutesBeforeStart: 5 },
        });
        eventId = data?.id ?? null;
      }
      await db.from("task_blocks").insert({ task_id: t.id, batch_id: batchId, account_id: acct.id, provider: acct.provider, external_event_id: eventId, starts_at: startIso, ends_at: endIso });
      // Show it in Haven right away; the next calendar sync updates the same row.
      const cal = (cals ?? []).find((c) => c.account_id === acct.id);
      if (cal && eventId) {
        await db.from("calendar_events").upsert(
          { calendar_id: cal.id, external_event_id: eventId, title, starts_at: startIso, ends_at: endIso, all_day: false, status: "confirmed", kind: "focus", business_id: t.business_id, attendees: [], updated_at: new Date().toISOString() },
          { onConflict: "calendar_id,external_event_id" },
        );
      }
      result.placed.push({ taskId: t.id, title, starts_at: startIso, ends_at: endIso, part: p.part, parts: p.parts, late: p.late, calendar: acct.external_account_id });
    } catch (e) {
      result.failed.push({ taskId: t.id, title, error: e instanceof Error ? e.message.slice(0, 160) : "Calendar error" });
    }
  }
  return result;
}

/** Removes time blocks (from the calendar and Haven): by task, by batch, or by block id. Future blocks only. */
export async function removeTaskBlocks(by: { taskId?: string; batchId?: string; blockId?: string }) {
  const db = adminClient();
  let q = db.from("task_blocks").select("id, account_id, provider, external_event_id").gt("ends_at", new Date().toISOString());
  if (by.taskId) q = q.eq("task_id", by.taskId);
  if (by.batchId) q = q.eq("batch_id", by.batchId);
  if (by.blockId) q = q.eq("id", by.blockId);
  if (!by.taskId && !by.batchId && !by.blockId) return 0;
  const { data } = await q;
  let n = 0;
  for (const b of data ?? []) {
    if (b.account_id && b.external_event_id) {
      try {
        if (b.provider === "google") {
          const cal = google.calendar({ version: "v3", auth: await clientForAccount(b.account_id) });
          await cal.events.delete({ calendarId: "primary", eventId: b.external_event_id, sendUpdates: "none" });
        } else {
          await graph(b.account_id, `/me/events/${b.external_event_id}`, { method: "DELETE" });
        }
      } catch {
        // Already gone from the calendar: fine.
      }
      await db.from("calendar_events").delete().eq("external_event_id", b.external_event_id);
    }
    await db.from("task_blocks").delete().eq("id", b.id);
    n++;
  }
  return n;
}

