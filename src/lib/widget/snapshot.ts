import "server-only";
import { adminClient } from "../supabase/admin";
import { brief, eventLane, eventsBetween, healthDays, latestPlan, myOpenTasks, waitingOnMe, weekBalance } from "../life/data";
import { addDays, greeting, istInstant, weekStartIST, ymdIST } from "../life/format";
import { LANE_SHORT, LANES, type Lane } from "../life/lanes";

/**
 * Everything the iPhone widgets show, in one small JSON document.
 * Read with the service role (the caller is a paired device, not a browser session),
 * so keep this read-only and limited to what a home-screen widget needs.
 */

export type WidgetEvent = { id: string; title: string; start: string; end: string; lane: Lane; kind: "event" | "block"; sub: string | null };
export type WidgetSnapshot = {
  v: 1;
  generatedAt: string;
  greeting: string;
  brief: { headline: string | null; focus: string | null } | null;
  events: WidgetEvent[];
  waiting: { count: number; items: { title: string; who: string | null; business: string | null; since: string | null; kind: "task" | "reply" }[] };
  tasks: { id: string; title: string; business: string | null; lane: Lane; due: string | null }[];
  health: { day: string; isToday: boolean; recovery: number | null; hrv: number | null; restingHr: number | null; sleepHours: number | null; strain: number | null } | null;
  balance: { lane: Lane; label: string; planned: number; actual: number; target: number | null }[];
  water: { ml: number; targetMl: number } | null;
};

type DB = Parameters<typeof waitingOnMe>[0];
const round1 = (n: number) => Math.round(n * 10) / 10;
const num = (v: unknown) => (v == null ? null : Number(v));
/** Plain ISO with milliseconds, so the iPhone parses every timestamp the same way. */
const iso = (v: string | null | undefined) => (v ? new Date(v).toISOString() : null);

export async function buildSnapshot(): Promise<WidgetSnapshot> {
  const d = adminClient() as unknown as DB;
  const now = new Date();
  const today = ymdIST(now);
  // Rest of today and all of tomorrow, so a late-evening widget can still say what's first tomorrow.
  const windowEnd = istInstant(addDays(today, 2), "00:00");
  const weekStart = weekStartIST(now);
  const nextWeekStart = addDays(weekStart, 7);
  const [b, events, plan, nextPlan, waiting, tasks, health, balance] = await Promise.all([
    brief(d),
    eventsBetween(d, now.toISOString(), windowEnd),
    latestPlan(d, weekStart),
    addDays(today, 1) === nextWeekStart ? latestPlan(d, nextWeekStart) : Promise.resolve(null),
    waitingOnMe(d),
    myOpenTasks(d, { limit: 60 }),
    healthDays(d, 2),
    weekBalance(d, weekStart),
  ]);

  const blocks = [...(plan?.blocks ?? []), ...(nextPlan?.blocks ?? [])].filter((x) => new Date(x.ends_at) > now && new Date(x.starts_at) < new Date(windowEnd) && x.outcome !== "skipped" && x.outcome !== "moved");
  const planned = new Set(blocks.map((x) => x.google_event_id).filter(Boolean));
  const list: WidgetEvent[] = [
    ...events
      .filter((e) => !e.all_day && !planned.has(e.external_id) && new Date(e.ends_at) > now)
      .map((e) => ({ id: e.id, title: e.title ?? "Busy", start: iso(e.starts_at)!, end: iso(e.ends_at)!, lane: eventLane(e.kind), kind: "event" as const, sub: e.business })),
    ...blocks.map((x) => ({ id: x.id, title: x.title, start: iso(x.starts_at)!, end: iso(x.ends_at)!, lane: x.lane, kind: "block" as const, sub: "Planned" })),
  ]
    .sort((a, c) => a.start.localeCompare(c.start))
    .slice(0, 12);

  const h = health.at(-1);
  return {
    v: 1,
    generatedAt: now.toISOString(),
    greeting: greeting(now),
    brief: b?.body ? { headline: b.body.headline ?? null, focus: b.body.focus ?? null } : null,
    events: list,
    waiting: {
      count: waiting.length,
      items: waiting.slice(0, 5).map((w) => ({ title: w.title, who: w.who, business: w.business, since: iso(w.since), kind: w.kind })),
    },
    tasks: tasks.slice(0, 6).map((t) => ({ id: t.id, title: t.title, business: t.business?.name ?? null, lane: t.lane, due: iso(t.due_at) })),
    health: h
      ? {
          day: h.day,
          isToday: h.day === today,
          recovery: num(h.recovery_pct),
          hrv: num(h.hrv_ms),
          restingHr: num(h.resting_hr),
          sleepHours: h.sleep_hours == null ? null : round1(Number(h.sleep_hours)),
          strain: h.day_strain == null ? null : round1(Number(h.day_strain)),
        }
      : null,
    balance: LANES.map((l) => ({ lane: l, label: LANE_SHORT[l], planned: round1(balance.planned[l]), actual: round1(balance.actual[l]), target: balance.target[l] ?? null })),
    water: await waterToday(today),
  };
}

/** Today's water from the health module (water_log + fitness_profile). Null until that module's tables exist. */
async function waterToday(today: string): Promise<WidgetSnapshot["water"]> {
  const db = adminClient();
  const [log, profile] = await Promise.all([
    db.from("water_log").select("ml").gte("drank_at", istInstant(today, "00:00")),
    db.from("fitness_profile").select("water_ml").eq("id", 1).maybeSingle(),
  ]);
  if (log.error) return null;
  const ml = (log.data ?? []).reduce((s, r) => s + Number(r.ml ?? 0), 0);
  return { ml, targetMl: Number(profile.data?.water_ml ?? 3500) };
}
