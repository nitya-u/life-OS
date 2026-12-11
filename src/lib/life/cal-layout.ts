/**
 * Pure helpers for the time-grid calendar (Tasks, Home, /calendar): where each event sits,
 * which ones clash, and where the free time is. Times are minutes from IST midnight.
 */

export type Span = { key: string; s: number; e: number };
export type Placed<T extends Span = Span> = T & { col: number; cols: number };

/** Side-by-side columns for overlapping events, like Google Calendar. */
export function layoutDay<T extends Span>(spans: T[]): Placed<T>[] {
  const order = [...spans].sort((a, b) => a.s - b.s || b.e - a.e);
  const placed: Placed<T>[] = [];
  let cluster: Placed<T>[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const cols = Math.max(1, ...cluster.map((c) => c.col + 1));
    for (const c of cluster) c.cols = cols;
    cluster = [];
  };
  for (const o of order) {
    if (o.s >= clusterEnd) {
      flush();
      clusterEnd = -1;
    }
    const used = new Set(cluster.filter((c) => c.e > o.s).map((c) => c.col));
    let col = 0;
    while (used.has(col)) col++;
    const p = { ...o, col, cols: 1 } as Placed<T>;
    cluster.push(p);
    placed.push(p);
    clusterEnd = Math.max(clusterEnd, o.e);
  }
  flush();
  return placed;
}

/** Keys of real meetings that overlap another real meeting (Martha's own blocks don't count). */
export function clashes(spans: (Span & { hard: boolean })[]): Set<string> {
  const hard = spans.filter((x) => x.hard).sort((a, b) => a.s - b.s);
  const out = new Set<string>();
  for (let i = 0; i < hard.length; i++)
    for (let j = i + 1; j < hard.length && hard[j].s < hard[i].e; j++) {
      out.add(hard[i].key);
      out.add(hard[j].key);
    }
  return out;
}

/** Free stretches of at least `min` minutes between `from` and `to`, ignoring nothing but the given busy spans. */
export function freeGaps(busy: { s: number; e: number }[], from: number, to: number, min = 30): { s: number; e: number }[] {
  const sorted = busy.filter((b) => b.e > from && b.s < to).sort((a, b) => a.s - b.s);
  const gaps: { s: number; e: number }[] = [];
  let cur = from;
  for (const b of sorted) {
    if (b.s - cur >= min) gaps.push({ s: cur, e: b.s });
    cur = Math.max(cur, b.e);
  }
  if (to - cur >= min) gaps.push({ s: cur, e: to });
  return gaps;
}

/** Busy minutes after merging overlaps. */
export function busyMinutes(busy: { s: number; e: number }[]): number {
  const sorted = [...busy].sort((a, b) => a.s - b.s);
  let total = 0;
  let cs = -1;
  let ce = -1;
  for (const b of sorted) {
    if (b.s > ce) {
      if (ce > cs) total += ce - cs;
      cs = b.s;
      ce = b.e;
    } else ce = Math.max(ce, b.e);
  }
  if (ce > cs) total += ce - cs;
  return total;
}

export const snap = (min: number, step = 15) => Math.round(min / step) * step;

/** "1h 20m", "45m", "2h". */
export function dur(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`;
}

/** "4:30 pm" from minutes of the day. */
export function clock(min: number): string {
  const m = ((min % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  const h12 = h % 12 || 12;
  return `${h12}${mm ? `:${String(mm).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
}

/**
 * Whether Nitya can move an event himself. Google stores attendees with `organizer` (from the
 * sync); events with nobody else on them are his. Unknown (older rows) counts as movable and the
 * server says so if the calendar refuses.
 */
export function canMove(attendees: { self?: boolean; organizer?: boolean }[] | null | undefined): boolean {
  const list = attendees ?? [];
  if (!list.some((a) => !a.self)) return true;
  const org = list.find((a) => a.organizer);
  return org ? !!org.self : true;
}
