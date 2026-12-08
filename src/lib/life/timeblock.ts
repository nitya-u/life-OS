/**
 * Pure time-blocking: given tasks (already in priority order) with the minutes Nitya wants
 * to give each, and everything that's already on his calendars, find the earliest free
 * slots inside working hours. No I/O here so it can be tested.
 */
import { addDays, istInstant, ymdIST } from "./format";

export type Span = { start: number; end: number }; // epoch ms
export type Want = { id: string; minutes: number; dueAt: number | null };
export type Placed = { id: string; start: number; end: number; part: number; parts: number; late: boolean };
export type Unplaced = { id: string; minutes: number; reason: string };

export type BlockOptions = {
  now: number;
  /** Last IST day (YYYY-MM-DD) that may hold a block. */
  lastDay: string;
  workStart: string; // "HH:MM" IST
  workEnd: string;
  weekends: boolean;
  /** Windows kept for meetings when possible (used only if a task fits nowhere else). */
  soft: { start: string; end: string }[];
  gapMin: number; // breathing room kept around meetings and between blocks
  maxChunkMin: number; // longer tasks are split into sessions of at most this
  dailyCapMin: number; // at most this much task time per day, so the day keeps some slack
};

export const DEFAULT_BLOCK_OPTIONS: Omit<BlockOptions, "now" | "lastDay"> = {
  workStart: "10:00",
  workEnd: "19:00",
  weekends: false,
  soft: [{ start: "11:00", end: "13:00" }],
  gapMin: 10,
  maxChunkMin: 120,
  dailyCapMin: 300,
};

const MIN = 60_000;
const STEP = 15 * MIN;

/** Split a task into sessions of at most maxChunk minutes, in 5-minute steps. */
export function chunks(minutes: number, maxChunk: number): number[] {
  const m = Math.max(5, Math.round(minutes / 5) * 5);
  const n = Math.ceil(m / maxChunk);
  const base = Math.floor(m / n / 5) * 5;
  const out = Array.from({ length: n }, () => base);
  let rest = m - base * n;
  for (let i = 0; rest > 0; i = (i + 1) % n, rest -= 5) out[i] += 5;
  return out;
}

function subtract(free: Span[], cut: Span): Span[] {
  const out: Span[] = [];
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

const ceilTo = (t: number, step: number) => Math.ceil(t / step) * step;

export function planBlocks(wants: Want[], busy: Span[], o: BlockOptions): { placed: Placed[]; unplaced: Unplaced[] } {
  const gap = o.gapMin * MIN;
  const days: { ymd: string; free: Span[]; soft: Span[]; used: number }[] = [];
  const firstDay = ymdIST(new Date(o.now));
  for (let ymd = firstDay; ymd <= o.lastDay; ymd = addDays(ymd, 1)) {
    const dow = new Date(`${ymd}T12:00:00+05:30`).getUTCDay(); // 0 = Sunday
    if (!o.weekends && (dow === 0 || dow === 6)) continue;
    const start = Math.max(Date.parse(istInstant(ymd, o.workStart)), ceilTo(o.now + 5 * MIN, STEP));
    const end = Date.parse(istInstant(ymd, o.workEnd));
    if (end - start < 15 * MIN) continue;
    let free: Span[] = [{ start, end }];
    for (const b of busy) free = subtract(free, { start: b.start - gap, end: b.end + gap });
    const soft = o.soft.map((s) => ({ start: Date.parse(istInstant(ymd, s.start)), end: Date.parse(istInstant(ymd, s.end)) }));
    days.push({ ymd, free, soft, used: 0 });
  }

  const find = (len: number, avoidSoft: boolean) => {
    for (const d of days) {
      if (d.used + len / MIN > o.dailyCapMin) continue;
      let free = d.free;
      if (avoidSoft) for (const s of d.soft) free = subtract(free, s);
      for (const f of free) {
        const start = ceilTo(f.start, 5 * MIN);
        if (f.end - start >= len) return { day: d, start };
      }
    }
    return null;
  };

  const placed: Placed[] = [];
  const unplaced: Unplaced[] = [];
  for (const w of wants) {
    const parts = chunks(w.minutes, o.maxChunkMin);
    const snapshot = days.map((d) => ({ free: d.free, used: d.used }));
    const mine: Placed[] = [];
    for (let i = 0; i < parts.length; i++) {
      const len = parts[i] * MIN;
      const hit = find(len, true) ?? find(len, false);
      if (!hit) break;
      const block = { start: hit.start, end: hit.start + len };
      hit.day.free = subtract(hit.day.free, { start: block.start, end: block.end + gap });
      hit.day.used += parts[i];
      mine.push({ id: w.id, ...block, part: i + 1, parts: parts.length, late: w.dueAt != null && w.dueAt > o.now && block.end > w.dueAt });
    }
    if (mine.length < parts.length) {
      // All or nothing per task: give the room back if only some sessions fit.
      days.forEach((d, i) => Object.assign(d, snapshot[i]));
      unplaced.push({ id: w.id, minutes: w.minutes, reason: parts.length > 1 ? "Not enough free time for every session" : "No free slot that long" });
      continue;
    }
    placed.push(...mine);
  }
  return { placed, unplaced };
}
