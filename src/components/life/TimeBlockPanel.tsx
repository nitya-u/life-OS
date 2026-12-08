"use client";
import { useMemo, useState, useTransition } from "react";
import { Icon } from "@/components/ui/icons";
import { scheduleTaskBlocks, undoTaskBatch, unscheduleTask } from "@/app/(app)/life-actions";
import type { ScheduleResult } from "@/lib/life/timeblock-run";

export type BlockTask = {
  id: string;
  title: string;
  clickup: boolean;
  business: string | null;
  lane: string;
  priority: number;
  due: { text: string; bad: boolean } | null;
  estimate_min: number | null;
  planned_min: number | null;
  url: string | null;
  blocks: { starts_at: string; ends_at: string }[];
};

const TZ = "Asia/Kolkata";
const when = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: TZ, weekday: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
const dur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m}m`);
const PRESETS = [15, 30, 45, 60, 90];

/**
 * Week plan side list: every open task (ClickUp first), a minutes box and an add toggle per
 * row, and one button that time-blocks all the picked tasks into free slots by priority.
 */
export function TimeBlockPanel({ tasks }: { tasks: BlockTask[] }) {
  const [source, setSource] = useState<"clickup" | "all">("clickup");
  const [q, setQ] = useState("");
  const [mins, setMins] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [weekends, setWeekends] = useState(false);
  const [result, setResult] = useState<ScheduleResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return tasks.filter((t) => (source === "all" || t.clickup) && (!needle || t.title.toLowerCase().includes(needle) || (t.business ?? "").toLowerCase().includes(needle)));
  }, [tasks, source, q]);

  const minutesFor = (t: BlockTask) => {
    const v = Number(mins[t.id]);
    return Number.isFinite(v) && v > 0 ? v : null;
  };
  const chosen = tasks.filter((t) => picked.has(t.id) && minutesFor(t));
  const total = chosen.reduce((s, t) => s + (minutesFor(t) ?? 0), 0);
  const clickupCount = tasks.filter((t) => t.clickup).length;

  const setMinutes = (id: string, v: string) => {
    setMins((m) => ({ ...m, [id]: v }));
    setPicked((p) => {
      const next = new Set(p);
      if (Number(v) > 0) next.add(id);
      else next.delete(id);
      return next;
    });
  };
  const toggle = (t: BlockTask) => {
    setPicked((p) => {
      const next = new Set(p);
      if (next.has(t.id)) next.delete(t.id);
      else {
        next.add(t.id);
        if (!minutesFor(t)) setMins((m) => ({ ...m, [t.id]: String(t.planned_min ?? t.estimate_min ?? 30) }));
      }
      return next;
    });
  };

  const run = () =>
    start(async () => {
      setError(null);
      try {
        const r = await scheduleTaskBlocks(
          chosen.map((t) => ({ id: t.id, minutes: minutesFor(t)! })),
          weekends,
        );
        setResult(r);
        const done = new Set(r.placed.map((p) => p.taskId));
        setPicked((p) => new Set([...p].filter((id) => !done.has(id))));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't add them. Try again.");
      }
    });

  return (
    <section className="card flex max-h-[calc(100dvh-7rem)] flex-col p-0" aria-label="Time-block tasks">
      <div className="border-b border-line px-4 pb-3 pt-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Time-block tasks</h2>
          <div className="flex rounded-md border border-line p-0.5 text-[11px]">
            <button type="button" onClick={() => setSource("clickup")} className={`rounded px-2 py-0.5 ${source === "clickup" ? "bg-hover text-ink" : "text-muted"}`}>
              ClickUp · {clickupCount}
            </button>
            <button type="button" onClick={() => setSource("all")} className={`rounded px-2 py-0.5 ${source === "all" ? "bg-hover text-ink" : "text-muted"}`}>
              All · {tasks.length}
            </button>
          </div>
        </div>
        <p className="mt-1 text-xs text-muted">Set minutes on the ones you want to do, then add them all. Haven fits them into free time by priority.</p>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter tasks…" className="field mt-2 !py-1.5" aria-label="Filter tasks" />
      </div>

      <ul className="min-h-0 flex-1 overflow-y-auto px-2 py-1">
        {shown.length === 0 && <li className="px-2 py-6 text-center text-sm text-muted">No open tasks here.</li>}
        {shown.map((t) => {
          const on = picked.has(t.id);
          const due = t.due;
          const scheduled = t.blocks.length > 0;
          return (
            <li key={t.id} className={`group rounded-lg px-2 py-2 ${on ? "bg-hover" : "hover:bg-hover/60"}`}>
              <div className="flex items-start gap-2">
                <button
                  type="button"
                  onClick={() => toggle(t)}
                  aria-pressed={on}
                  aria-label={on ? `Don't add ${t.title}` : `Add ${t.title} to calendar`}
                  title={on ? "Picked" : "Add to calendar"}
                  className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md border transition-colors ${on ? "border-accent bg-accent text-bg" : "border-line text-muted hover:text-ink"}`}
                >
                  {on ? <Icon.check size={13} /> : <Icon.week size={13} />}
                </button>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] leading-snug">
                    {t.priority <= 1 && <span className="mr-1 text-bad" title="Urgent">●</span>}
                    {t.url ? (
                      <a href={t.url} target="_blank" rel="noreferrer" className="hover:underline">
                        {t.title}
                      </a>
                    ) : (
                      t.title
                    )}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted">
                    <span className={`inline-flex items-center gap-1 lane-${t.lane}`}>
                      <span className="dot lane-dot !h-1.5 !w-1.5" />
                      {t.business ?? "No business"}
                    </span>
                    {due && <span className={due.bad ? "text-bad" : ""}>· {due.text}</span>}
                  </p>
                  {scheduled && (
                    <p className="mt-1 flex items-center gap-1.5 text-[11px]">
                      <span className="chip !text-ink">
                        <Icon.week size={11} /> {t.blocks.map((b) => when(b.starts_at)).join(", ")}
                      </span>
                      <button type="button" onClick={() => start(() => unscheduleTask(t.id))} className="text-muted hover:text-bad" aria-label={`Remove ${t.title} from calendar`}>
                        Remove
                      </button>
                    </p>
                  )}
                </div>
                <label className="flex shrink-0 items-center gap-1">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={5}
                    max={480}
                    step={5}
                    value={mins[t.id] ?? ""}
                    onChange={(e) => setMinutes(t.id, e.target.value)}
                    placeholder={String(t.planned_min ?? t.estimate_min ?? "")}
                    aria-label={`Minutes for ${t.title}`}
                    className="w-14 rounded-md border border-line bg-bg px-1.5 py-1 text-right text-[13px] tabular-nums outline-none placeholder:text-faint focus:border-accent"
                  />
                  <span className="text-[11px] text-muted">min</span>
                </label>
              </div>
              {on && (
                <div className="ml-8 mt-1.5 flex flex-wrap gap-1">
                  {PRESETS.map((m) => (
                    <button key={m} type="button" onClick={() => setMinutes(t.id, String(m))} className={`chip hover:text-ink ${Number(mins[t.id]) === m ? "!bg-accent !text-bg" : ""}`}>
                      {dur(m)}
                    </button>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <div className="space-y-2 border-t border-line px-4 py-3">
        {result && (
          <div className="rounded-lg bg-surface p-2.5 text-xs" role="status">
            {result.placed.length > 0 && (
              <>
                <p className="font-medium">
                  Added {result.placed.length} block{result.placed.length === 1 ? "" : "s"} to your calendar
                </p>
                <ul className="mt-1 max-h-28 space-y-0.5 overflow-y-auto text-muted">
                  {result.placed.map((p) => (
                    <li key={`${p.taskId}-${p.part}`} className="truncate">
                      <span className="tabular-nums text-ink">{when(p.starts_at)}</span> · {p.title}
                      {p.late && <span className="text-bad"> · after due date</span>}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {result.unplaced.length > 0 && (
              <p className="mt-1 text-bad">
                Didn&apos;t fit before next Sunday: {result.unplaced.map((u) => `${u.title} (${dur(u.minutes)})`).join(", ")}
              </p>
            )}
            {result.failed.length > 0 && <p className="mt-1 text-bad">Calendar refused: {result.failed.map((f) => f.title).join(", ")}</p>}
            {result.placed.length === 0 && result.unplaced.length === 0 && result.failed.length === 0 && <p className="text-muted">Nothing to add.</p>}
            <div className="mt-1.5 flex gap-3">
              {result.batchId && result.placed.length > 0 && (
                <button type="button" disabled={pending} onClick={() => start(async () => { await undoTaskBatch(result.batchId!); setResult(null); })} className="text-muted underline underline-offset-2 hover:text-ink">
                  Undo
                </button>
              )}
              <button type="button" onClick={() => setResult(null)} className="text-muted hover:text-ink">
                Dismiss
              </button>
            </div>
          </div>
        )}
        {error && <p className="text-xs text-bad">{error}</p>}
        <div className="flex items-center justify-between gap-2">
          <label className="flex items-center gap-1.5 text-xs text-muted">
            <input type="checkbox" checked={weekends} onChange={(e) => setWeekends(e.target.checked)} className="accent-current" />
            Weekends too
          </label>
          {chosen.length > 0 && (
            <button type="button" onClick={() => setPicked(new Set())} className="text-xs text-muted hover:text-ink">
              Clear
            </button>
          )}
        </div>
        <button type="button" onClick={run} disabled={pending || chosen.length === 0} className="btn w-full" aria-busy={pending}>
          {pending ? "Finding slots…" : chosen.length ? `Add ${chosen.length} to calendar · ${dur(total)}` : "Pick tasks to add"}
        </button>
      </div>
    </section>
  );
}
