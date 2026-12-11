import "server-only";
import { eventLane, latestPlan, type DB } from "./data";
import { addDays, istInstant, weekStartIST } from "./format";
import { canMove } from "./cal-layout";
import { guessLane, type Lane } from "./lanes";
import { DEFAULT_REFLOW } from "./reflow";

/** One thing on the time grid. kind: a real event, Martha's week-plan block, or a task Nitya time-blocked. */
export type CalItem = {
  id: string;
  kind: "event" | "block" | "task";
  title: string;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  lane: Lane;
  sub: string | null;
  account: string | null;
  /** People other than Nitya on the invite (moving it notifies them). */
  others: number;
  /** False when someone else organises it, so only they can move it. */
  movable: boolean;
  declined: boolean;
};

type Row = {
  id: string;
  external_event_id: string | null;
  title: string | null;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  kind: string;
  status: string | null;
  attendees: { self?: boolean; organizer?: boolean; response?: string }[] | null;
  businesses: { name: string } | null;
  calendars: { included: boolean | null; connected_accounts: { external_account_id: string } | null } | null;
};

/** Every calendar plus Martha's blocks for IST days [fromYmd, toYmd). */
export async function calendarItems(d: DB, fromYmd: string, toYmd: string): Promise<CalItem[]> {
  const from = istInstant(fromYmd, "00:00");
  const to = istInstant(toYmd, "00:00");
  const weeks = new Set<string>();
  for (let day = fromYmd; day < toYmd; day = addDays(day, 1)) weeks.add(weekStartIST(new Date(`${day}T12:00:00+05:30`)));
  const [{ data: evs }, plans, { data: tblocks }] = await Promise.all([
    d
      .from("calendar_events")
      .select("id, external_event_id, title, starts_at, ends_at, all_day, kind, status, attendees, businesses(name), calendars(included, connected_accounts(external_account_id))")
      .lt("starts_at", to)
      .gt("ends_at", from)
      .neq("status", "cancelled")
      .order("starts_at")
      .limit(600),
    Promise.all([...weeks].map((w) => latestPlan(d, w))),
    d.from("task_blocks").select("external_event_id, tasks(title, lane, category, owner, blocking_others, businesses(slug))").lt("starts_at", to).gt("ends_at", from),
  ]);
  const blocks = plans.flatMap((p) => p?.blocks ?? []).filter((b) => b.starts_at < to && b.ends_at > from);
  const mine = new Set(blocks.map((b) => b.google_event_id).filter(Boolean));
  type TB = { external_event_id: string | null; tasks: { title: string; lane: string | null; category: string | null; owner: string; blocking_others: boolean; businesses: { slug: string } | null } | null };
  const taskLane = new Map(
    ((tblocks ?? []) as unknown as TB[])
      .filter((b) => b.external_event_id && b.tasks)
      .map((b) => [b.external_event_id!, guessLane({ lane: b.tasks!.lane, category: b.tasks!.category, owner: b.tasks!.owner, blocking_others: b.tasks!.blocking_others, business_slug: b.tasks!.businesses?.slug, title: b.tasks!.title }) as Lane]),
  );

  const items: CalItem[] = [];
  for (const e of (evs ?? []) as unknown as Row[]) {
    if (e.calendars?.included === false) continue;
    if (e.external_event_id && mine.has(e.external_event_id)) continue; // shown as Martha's block instead
    const att = e.attendees ?? [];
    const others = att.filter((a) => !a.self).length;
    const tl = e.external_event_id ? taskLane.get(e.external_event_id) : undefined;
    const me = att.find((a) => a.self);
    items.push({
      id: e.id,
      kind: tl ? "task" : "event",
      title: e.title ?? "(busy)",
      starts_at: e.starts_at,
      ends_at: e.ends_at,
      all_day: e.all_day,
      lane: tl ?? eventLane(e.kind),
      sub: e.businesses?.name ?? null,
      account: e.calendars?.connected_accounts?.external_account_id ?? null,
      others,
      movable: canMove(att),
      declined: me?.response === "declined",
    });
  }
  for (const b of blocks)
    items.push({
      id: b.id,
      kind: "block",
      title: b.title,
      starts_at: b.starts_at,
      ends_at: b.ends_at,
      all_day: false,
      lane: b.lane,
      sub: b.moved_note ?? "Planned by Martha",
      account: null,
      others: 0,
      movable: true,
      declined: false,
    });
  return items.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
}

/** Nitya's working hours in minutes from midnight (settings.ideal_week, else the scheduler's 10:00-19:00). */
export async function workHours(d: DB): Promise<{ start: number; end: number }> {
  const { data } = await d.from("settings").select("value").eq("key", "ideal_week").maybeSingle();
  const iw = (data?.value ?? {}) as { work_start?: string; work_end?: string };
  const min = (v: unknown, dflt: string) => {
    const s = typeof v === "string" && /^\d{1,2}:\d{2}$/.test(v) ? v : dflt;
    const [h, m] = s.split(":").map(Number);
    return h * 60 + m;
  };
  return { start: min(iw.work_start, DEFAULT_REFLOW.workStart), end: min(iw.work_end, DEFAULT_REFLOW.workEnd) };
}
