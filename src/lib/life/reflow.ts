/**
 * Keeps Martha's blocks (week-plan blocks and time-blocked tasks) in genuinely free time.
 * Pure, so it can be tested: given the blocks and everything busy on every connected
 * calendar, it says which blocks stay, which move (and where), and which can't fit.
 *
 * The rules (Nitya, 10 Dec: "place tasks only in empty slots and update when the schedule changes"):
 * - Real calendar events always win. A block that now overlaps one (with a 10-minute buffer) moves.
 * - A block that still fits never moves, so the plan doesn't jump around every sync.
 * - A moved block goes to the free slot closest to its old time: same day first, then the next days.
 * - Work blocks (team, goals, admin) stay inside working hours and off lunch (13:00-14:00 unless a
 *   real "Lunch" event that day already covers it). Weekends only if the block was on a weekend.
 * - Family time isn't pushed out by personal events (a lunch inside a family afternoon is fine).
 * - Gym and family blocks are moved, never dropped, in wider windows (06:00-21:30 / 07:00-22:30).
 *   A gym block on a day that already has a real workout event is "covered" and hidden.
 * - If a work block can't fit whole, it may shrink to half (at least 30 minutes) before it's parked.
 * - Blocks already started or past are left alone.
 */
import { addDays, istInstant, ymdIST } from "./format";
import type { Lane } from "./lanes";

/** personal: a personal event (lunch, errands); family time can sit around it. */
export type BusySpan = { start: number; end: number; workout?: boolean; lunch?: boolean; personal?: boolean };
export type FlexBlock = { id: string; kind: "plan" | "task"; lane: Lane; start: number; end: number; lastDay: string };
export type ReflowResult = { id: string; kind: "plan" | "task"; action: "keep" | "move" | "park" | "covered"; start: number; end: number };

export type ReflowOptions = {
  now: number;
  workStart: string; // "HH:MM" IST
  workEnd: string;
  gapMin: number;
  lunch: { start: string; end: string };
  minShrinkMin: number;
};

export const DEFAULT_REFLOW: Omit<ReflowOptions, "now"> = {
  workStart: "10:00",
  workEnd: "19:00",
  gapMin: 10,
  lunch: { start: "13:00", end: "14:00" },
  minShrinkMin: 30,
};

const MIN = 60_000;
const STEP = 5 * MIN;
const ceil5 = (t: number) => Math.ceil(t / STEP) * STEP;
const floor5 = (t: number) => Math.floor(t / STEP) * STEP;
const isWork = (l: Lane) => l === "team" || l === "goal" || l === "admin";
const ORDER: Lane[] = ["fitness", "family", "team", "goal", "admin"];

function windowFor(lane: Lane, o: ReflowOptions) {
  if (lane === "fitness") return { start: "06:00", end: "21:30" };
  if (lane === "family") return { start: "07:00", end: "22:30" };
  return { start: o.workStart, end: o.workEnd };
}

const isWeekend = (ymd: string) => {
  const dow = new Date(`${ymd}T12:00:00+05:30`).getUTCDay();
  return dow === 0 || dow === 6;
};

function subtract(free: { start: number; end: number }[], cut: { start: number; end: number }) {
  const out: { start: number; end: number }[] = [];
  for (const f of free) {
    if (cut.end <= f.start || cut.start >= f.end) {
      out.push(f);
      continue;
    }
    if (cut.start > f.start) out.push({ start: f.start, end: cut.start });
    if (cut.end < f.end) out.push({ start: cut.end, end: f.end });
  }
  return out;
}

export function reflow(blocks: FlexBlock[], busy: BusySpan[], o: ReflowOptions): ReflowResult[] {
  const gap = o.gapMin * MIN;
  const earliest = ceil5(o.now + 5 * MIN);
  const occupied: { start: number; end: number }[] = []; // blocks already settled this run
  const out: ReflowResult[] = [];

  const dayHas = (ymd: string, pred: (b: BusySpan) => boolean) => {
    const s = Date.parse(istInstant(ymd, "00:00"));
    const e = s + 24 * 60 * MIN;
    return busy.some((b) => pred(b) && b.start < e && b.end > s);
  };

  /** Free spans on a day for a lane, after meetings (with buffer), settled blocks and lunch. */
  const freeOn = (ymd: string, lane: Lane, from = earliest) => {
    const w = windowFor(lane, o);
    let free = [{ start: Math.max(Date.parse(istInstant(ymd, w.start)), from), end: Date.parse(istInstant(ymd, w.end)) }].filter((f) => f.end > f.start);
    for (const b of busy) if (!(lane === "family" && b.personal)) free = subtract(free, { start: b.start - gap, end: b.end + gap });
    for (const b of occupied) free = subtract(free, b); // Martha's own blocks may sit back to back
    if (isWork(lane) && !dayHas(ymd, (b) => !!b.lunch)) free = subtract(free, { start: Date.parse(istInstant(ymd, o.lunch.start)), end: Date.parse(istInstant(ymd, o.lunch.end)) });
    return free;
  };

  const fits = (b: FlexBlock) => {
    const ymd = ymdIST(new Date(b.start));
    return freeOn(ymd, b.lane, o.now).some((f) => f.start <= b.start && f.end >= b.end);
  };

  // 1. Started or past: untouched, but they hold their time.
  const future: FlexBlock[] = [];
  for (const b of blocks) {
    if (b.start <= o.now) {
      out.push({ id: b.id, kind: b.kind, action: "keep", start: b.start, end: b.end });
      occupied.push(b);
    } else future.push(b);
  }

  // 2. Gym blocks on a day that already has a real workout: the real one wins.
  const rest: FlexBlock[] = [];
  for (const b of future) {
    if (b.lane === "fitness" && dayHas(ymdIST(new Date(b.start)), (x) => !!x.workout)) out.push({ id: b.id, kind: b.kind, action: "covered", start: b.start, end: b.end });
    else rest.push(b);
  }

  // 3. Blocks that still fit stay exactly where they are.
  rest.sort((a, b) => a.start - b.start);
  const misfits: FlexBlock[] = [];
  for (const b of rest) {
    if (fits(b)) {
      out.push({ id: b.id, kind: b.kind, action: "keep", start: b.start, end: b.end });
      occupied.push(b);
    } else misfits.push(b);
  }

  // 4. Everything else moves to the nearest free slot: gym and family first (never dropped), then work.
  misfits.sort((a, b) => ORDER.indexOf(a.lane) - ORDER.indexOf(b.lane) || a.start - b.start);
  for (const b of misfits) {
    const len = b.end - b.start;
    const origDay = ymdIST(new Date(b.start));
    const timeOfDay = b.start - Date.parse(istInstant(origDay, "00:00"));
    const lengths = isWork(b.lane) && len > o.minShrinkMin * MIN ? [len, Math.max(o.minShrinkMin * MIN, floor5(len / 2))] : [len];
    let hit: { start: number; end: number } | null = null;
    for (const L of lengths) {
      for (let ymd = origDay; ymd <= b.lastDay && !hit; ymd = addDays(ymd, 1)) {
        if (isWork(b.lane) && isWeekend(ymd) && !isWeekend(origDay)) continue;
        const target = Date.parse(istInstant(ymd, "00:00")) + timeOfDay;
        let best: { start: number; d: number } | null = null;
        for (const f of freeOn(ymd, b.lane)) {
          const lo = ceil5(f.start);
          const hi = floor5(f.end - L);
          if (hi < lo) continue;
          const s = Math.min(Math.max(ceil5(target), lo), hi);
          const d = Math.abs(s - target);
          if (!best || d < best.d) best = { start: s, d };
        }
        if (best) hit = { start: best.start, end: best.start + L };
      }
      if (hit) break;
    }
    if (hit) {
      out.push({ id: b.id, kind: b.kind, action: "move", ...hit });
      occupied.push(hit);
    } else out.push({ id: b.id, kind: b.kind, action: "park", start: b.start, end: b.end });
  }
  return out;
}
