import "server-only";
import { google } from "googleapis";
import { adminClient } from "@/lib/supabase/admin";
import { clientForAccount } from "@/lib/google/oauth";
import { graph } from "@/lib/microsoft/graph";
import { planCalendarAccount } from "./calendar-push";
import { removeTaskBlocks } from "./timeblock-run";
import { addDays, istInstant, weekStartIST } from "./format";
import { guessLane, isLane, type Lane } from "./lanes";
import { DEFAULT_REFLOW, reflow, type BusySpan, type FlexBlock } from "./reflow";

type Attendee = { self?: boolean; response?: string | null };

const hhmm = (v: unknown, d: string) => (typeof v === "string" && /^\d{1,2}:\d{2}$/.test(v) ? v : d);
const fmt = (ms: number) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", weekday: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(ms));

/**
 * Re-checks every future Martha block (this and next week's plan, plus time-blocked tasks)
 * against every connected calendar and moves the ones a meeting now sits on. Runs after each
 * calendar sync, so a new, moved or cancelled meeting is reflected within minutes.
 */
export async function reflowSchedule(now = Date.now()) {
  const db = adminClient();
  const nowIso = new Date(now).toISOString();
  const weekStart = weekStartIST(new Date(now));
  const horizonEnd = istInstant(addDays(weekStart, 14), "00:00");

  const [{ data: plans }, { data: taskBlocks }, { data: events }, { data: ideal }] = await Promise.all([
    db.from("week_plans").select("id, week_start, version, status").in("week_start", [weekStart, addDays(weekStart, 7)]).neq("status", "superseded").order("version", { ascending: false }),
    db.from("task_blocks").select("id, task_id, account_id, provider, external_event_id, starts_at, ends_at, tasks(lane, category, owner, blocking_others, title, businesses(slug))").gt("ends_at", nowIso),
    db.from("calendar_events").select("external_event_id, title, starts_at, ends_at, all_day, kind, status, attendees, calendars!inner(included)").eq("calendars.included", true).lt("starts_at", horizonEnd).gt("ends_at", nowIso).neq("status", "cancelled").limit(2000),
    db.from("settings").select("value").eq("key", "ideal_week").maybeSingle(),
  ]);

  // The latest plan per week (the one Home and Tasks show).
  const latest = new Map<string, { id: string; week_start: string }>();
  for (const p of plans ?? []) if (!latest.has(p.week_start)) latest.set(p.week_start, p);
  const planWeek = new Map([...latest.values()].map((p) => [p.id, p.week_start]));
  const { data: planBlocks } = planWeek.size
    ? await db.from("plan_blocks").select("id, plan_id, starts_at, ends_at, lane, title, google_event_id, parked, outcome").in("plan_id", [...planWeek.keys()]).gt("ends_at", nowIso)
    : { data: [] as never[] };

  const pbs = (planBlocks ?? []).filter((b) => b.outcome !== "skipped" && b.outcome !== "moved");
  const own = new Set<string>([...pbs.map((b) => b.google_event_id), ...(taskBlocks ?? []).map((b) => b.external_event_id)].filter((x): x is string => !!x));

  const busy: BusySpan[] = (events ?? [])
    .filter((e) => !e.all_day && e.starts_at && e.ends_at && !own.has(e.external_event_id))
    // A meeting Nitya declined doesn't take his time.
    .filter((e) => !((e.attendees ?? []) as Attendee[]).some((a) => a.self && a.response === "declined"))
    .map((e) => ({ start: Date.parse(e.starts_at!), end: Date.parse(e.ends_at!), workout: e.kind === "workout", personal: e.kind === "personal", lunch: /\blunch\b/i.test(e.title ?? "") }));

  type TB = { id: string; task_id: string; account_id: string | null; provider: string | null; external_event_id: string | null; starts_at: string; ends_at: string; tasks: { lane: string | null; category: string | null; owner: string; blocking_others: boolean; title: string; businesses: { slug: string } | null } | null };
  const tbs = (taskBlocks ?? []) as unknown as TB[];

  const flex: FlexBlock[] = [
    ...pbs.map((b) => ({ id: b.id, kind: "plan" as const, lane: (isLane(b.lane) ? b.lane : "goal") as Lane, start: Date.parse(b.starts_at), end: Date.parse(b.ends_at), lastDay: addDays(planWeek.get(b.plan_id)!, 6) })),
    ...tbs.map((b) => ({
      id: b.id,
      kind: "task" as const,
      lane: (b.tasks ? guessLane({ lane: b.tasks.lane, category: b.tasks.category, owner: b.tasks.owner, blocking_others: b.tasks.blocking_others, business_slug: b.tasks.businesses?.slug, title: b.tasks.title }) : "goal") as Lane,
      start: Date.parse(b.starts_at),
      end: Date.parse(b.ends_at),
      lastDay: addDays(weekStart, 13),
    })),
  ];

  const iw = (ideal?.value ?? {}) as { work_start?: string; work_end?: string };
  const results = reflow(flex, busy, { ...DEFAULT_REFLOW, now, workStart: hhmm(iw.work_start, DEFAULT_REFLOW.workStart), workEnd: hhmm(iw.work_end, DEFAULT_REFLOW.workEnd) });

  const summary = { checked: flex.length, moved: [] as string[], parked: [] as string[], covered: 0, unparked: 0, errors: [] as string[] };
  const pbById = new Map(pbs.map((b) => [b.id, b]));
  const tbById = new Map(tbs.map((b) => [b.id, b]));
  let planCal: Awaited<ReturnType<typeof calendarFor>> | undefined;
  const stamp = new Date(now).toISOString();

  for (const r of results) {
    if (r.kind === "plan") {
      const b = pbById.get(r.id)!;
      if (r.action === "keep") {
        if (b.parked && r.start > now) {
          await db.from("plan_blocks").update({ parked: false, moved_note: null }).eq("id", b.id);
          summary.unparked++;
        }
        continue;
      }
      if (r.action === "move") {
        const startIso = new Date(r.start).toISOString();
        const endIso = new Date(r.end).toISOString();
        await db.from("plan_blocks").update({ starts_at: startIso, ends_at: endIso, parked: false, moved_at: stamp, moved_note: `Moved from ${fmt(Date.parse(b.starts_at))}: a meeting took that slot` }).eq("id", b.id);
        if (b.google_event_id) {
          planCal ??= await calendarFor();
          await planCal?.events.patch({ calendarId: "primary", eventId: b.google_event_id, requestBody: { start: { dateTime: startIso, timeZone: "Asia/Kolkata" }, end: { dateTime: endIso, timeZone: "Asia/Kolkata" } } }).catch((e) => summary.errors.push(String(e).slice(0, 120)));
        }
        summary.moved.push(`${b.title}: ${fmt(Date.parse(b.starts_at))} -> ${fmt(r.start)}`);
        continue;
      }
      // park / covered: hide it, keep its original time so it can come back if the slot frees up.
      if (b.parked) continue;
      const note = r.action === "covered" ? "Your calendar already has a workout that day" : "No free slot left this week";
      await db.from("plan_blocks").update({ parked: true, moved_at: stamp, moved_note: note }).eq("id", b.id);
      if (b.google_event_id) {
        planCal ??= await calendarFor();
        await planCal?.events.delete({ calendarId: "primary", eventId: b.google_event_id }).catch(() => null);
        await db.from("plan_blocks").update({ google_event_id: null }).eq("id", b.id);
      }
      if (r.action === "covered") summary.covered++;
      else summary.parked.push(b.title);
      continue;
    }

    // Time-blocked task: a real event on one of Nitya's calendars.
    const b = tbById.get(r.id)!;
    if (r.action === "keep") continue;
    const title = b.tasks?.title ?? "Task";
    if (r.action === "move") {
      const startIso = new Date(r.start).toISOString();
      const endIso = new Date(r.end).toISOString();
      try {
        if (b.account_id && b.external_event_id) {
          if (b.provider === "google") {
            const cal = google.calendar({ version: "v3", auth: await clientForAccount(b.account_id) });
            await cal.events.patch({ calendarId: "primary", eventId: b.external_event_id, sendUpdates: "none", requestBody: { start: { dateTime: startIso, timeZone: "Asia/Kolkata" }, end: { dateTime: endIso, timeZone: "Asia/Kolkata" } } });
          } else {
            const ist = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3600_000).toISOString().slice(0, 19);
            await graph(b.account_id, `/me/events/${b.external_event_id}`, { method: "PATCH", body: { start: { dateTime: ist(startIso), timeZone: "India Standard Time" }, end: { dateTime: ist(endIso), timeZone: "India Standard Time" } } });
          }
          await db.from("calendar_events").update({ starts_at: startIso, ends_at: endIso, updated_at: stamp }).eq("external_event_id", b.external_event_id);
        }
        await db.from("task_blocks").update({ starts_at: startIso, ends_at: endIso, moved_at: stamp }).eq("id", b.id);
        summary.moved.push(`${title}: ${fmt(Date.parse(b.starts_at))} -> ${fmt(r.start)}`);
      } catch (e) {
        summary.errors.push(`${title}: ${String(e).slice(0, 120)}`);
      }
      continue;
    }
    // No room before the end of next week: take it off the calendar; the task shows as unscheduled again.
    await removeTaskBlocks({ blockId: b.id }).catch((e) => summary.errors.push(String(e).slice(0, 120)));
    summary.parked.push(title);
  }
  return summary;
}

async function calendarFor() {
  const account = await planCalendarAccount();
  return account ? google.calendar({ version: "v3", auth: await clientForAccount(account.id) }) : null;
}
