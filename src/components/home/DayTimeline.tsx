import { fmtTime } from "@/lib/time";
import { minutesOfDayIST } from "@/lib/life/format";
import type { Lane } from "@/lib/life/lanes";

export type TimelineEntry = { id: string; starts_at: string; ends_at: string; title: string; lane: Lane; kind: "event" | "block"; sub?: string | null };

/**
 * The whole day on a vertical hour grid (like Notion Calendar's day view), with a live "now" line.
 * Overlapping meetings sit side by side.
 */
export function DayTimeline({ items, now, hourPx = 46, from = 8, to = 21 }: { items: TimelineEntry[]; now: number; hourPx?: number; from?: number; to?: number }) {
  const mins = items.map((i) => [minutesOfDayIST(i.starts_at), Math.max(minutesOfDayIST(i.starts_at) + 15, minutesOfDayIST(i.ends_at) || 24 * 60)] as const);
  const start = Math.min(from * 60, ...mins.map((m) => Math.floor(m[0] / 60) * 60));
  const end = Math.max(to * 60, ...mins.map((m) => Math.ceil(m[1] / 60) * 60));
  const px = (m: number) => ((m - start) / 60) * hourPx;
  const nowMin = minutesOfDayIST(new Date(now).toISOString());

  // Simple overlap layout: greedy columns within each cluster of overlapping items.
  const order = items.map((it, i) => ({ it, s: mins[i][0], e: mins[i][1] })).sort((a, b) => a.s - b.s || b.e - a.e);
  const placed: { it: TimelineEntry; s: number; e: number; col: number; cols: number }[] = [];
  let cluster: typeof placed = [];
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
    const p = { ...o, col, cols: 1 };
    cluster.push(p);
    placed.push(p);
    clusterEnd = Math.max(clusterEnd, o.e);
  }
  flush();

  const hours = Array.from({ length: (end - start) / 60 + 1 }, (_, i) => start / 60 + i);
  return (
    <div className="relative" style={{ height: px(end) + 8 }}>
      {hours.map((h) => (
        <div key={h} className="absolute inset-x-0 flex items-start gap-2" style={{ top: px(h * 60) }}>
          <span className="w-11 shrink-0 -translate-y-1.5 text-right text-[10px] tabular-nums text-faint">{h === 12 ? "12 pm" : h > 12 ? `${h - 12} pm` : `${h} am`}</span>
          <div className="h-px flex-1 bg-line" />
        </div>
      ))}
      <div className="absolute inset-y-0 left-[52px] right-0">
        {placed.map(({ it, s, e, col, cols }) => {
          const past = new Date(it.ends_at).getTime() < now;
          const live = !past && new Date(it.starts_at).getTime() <= now;
          const h = Math.max(18, px(e) - px(s) - 2);
          return (
            <div
              key={`${it.kind}-${it.id}`}
              className={`cal-block lane-${it.lane} absolute overflow-hidden ${it.kind === "block" ? "draft" : ""} ${past ? "opacity-45" : ""} ${live ? "ring-1 ring-[var(--lane)]" : ""}`}
              style={{ top: px(s) + 1, height: h, left: `calc(${(col / cols) * 100}% + ${col ? 2 : 0}px)`, width: `calc(${100 / cols}% - ${cols > 1 ? 2 : 0}px)` }}
              title={`${fmtTime(it.starts_at)}–${fmtTime(it.ends_at)} ${it.title}`}
            >
              <p className="truncate text-[12px] font-medium leading-tight">{it.title}</p>
              {h > 30 && (
                <p className="truncate text-[10.5px] text-muted">
                  {fmtTime(it.starts_at)}–{fmtTime(it.ends_at)}
                  {it.sub ? ` · ${it.sub}` : ""}
                </p>
              )}
            </div>
          );
        })}
        {nowMin >= start && nowMin <= end && (
          <div className="pointer-events-none absolute -left-[6px] right-0 z-10 flex items-center" style={{ top: px(nowMin) - 4 }}>
            <span className="h-2 w-2 rounded-full bg-bad" />
            <span className="h-[1.5px] flex-1 bg-bad" />
          </div>
        )}
      </div>
    </div>
  );
}
