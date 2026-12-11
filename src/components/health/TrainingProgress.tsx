import type { LiftProgress, MuscleProgress, Summary } from "@/lib/health/training";
import { dayLabel, ymdIST } from "@/lib/life/format";

type Props = {
  progress: { muscles: MuscleProgress[]; lifts: LiftProgress[]; sessions: number; guidance: string[] };
  recent: { id: string; started_at: string; title: string | null; summary: unknown }[];
};

/** Weekly sets per body part against his targets, lift trends, and what to change next. */
export function TrainingProgress({ progress, recent }: Props) {
  if (!progress.sessions) {
    return (
      <div className="mx-auto mt-8 max-w-lg">
        <p className="label mb-1">Progress</p>
        <p className="text-sm text-muted">Log a workout here and I&apos;ll track every lift and each body part from week to week, and tell you when to go heavier, when a lift has stalled, and which areas are falling behind.</p>
      </div>
    );
  }
  const max = Math.max(...progress.muscles.map((m) => Math.max(m.target.max, m.thisWeek)));
  const shown = progress.muscles.filter((m) => m.target.min > 0 || m.thisWeek > 0);
  return (
    <div className="mx-auto mt-8 max-w-lg space-y-4">
      {progress.guidance.length > 0 && (
        <section className="card border-fitness">
          <p className="label mb-1">What to do next</p>
          <ul className="space-y-1 text-sm">
            {progress.guidance.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="card">
        <div className="mb-3 flex items-baseline justify-between">
          <p className="label">Sets per body part · last 7 days</p>
          <span className="text-[11px] text-muted">band = target</span>
        </div>
        <div className="space-y-2">
          {shown.map((m) => (
            <div key={m.muscle} className="grid grid-cols-[6.5rem_1fr_2.5rem] items-center gap-2 text-sm">
              <span className={m.target.focus ? "font-medium" : "text-muted"}>
                {m.muscle}
                {m.target.focus ? " ★" : ""}
              </span>
              <div className="relative h-3 rounded-full bg-line">
                <div className="absolute inset-y-0 rounded-full opacity-25" style={{ left: `${(m.target.min / max) * 100}%`, width: `${((m.target.max - m.target.min) / max) * 100}%`, background: "var(--fitness)" }} />
                <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.min(100, (m.thisWeek / max) * 100)}%`, background: m.status === "under" ? "var(--warn)" : m.status === "over" ? "var(--bad)" : "var(--fitness)" }} />
              </div>
              <span className="text-right tabular-nums text-muted">{m.thisWeek}</span>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[11px] text-muted">★ your focus areas (abs, shoulders, arms). Secondary muscles count as half a set.</p>
      </section>

      {progress.lifts.length > 0 && (
        <section className="card">
          <p className="label mb-2">Lifts · estimated 1-rep max</p>
          <div className="divide-y divide-line">
            {progress.lifts.slice(0, 16).map((l) => (
              <div key={l.key} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                <div className="min-w-0">
                  <p className="truncate">
                    {l.pr ? "🏆 " : ""}
                    {l.exercise}
                    {l.stalled ? <span className="ml-1 text-xs text-warn">stalled</span> : null}
                  </p>
                  <p className="truncate text-xs text-muted">{dayLabel(l.lastDate, { day: "numeric", month: "short" })}: {l.lastSets}</p>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <p>{l.best ? `${l.best} kg` : "–"}</p>
                  {l.change4w != null && <p className="text-xs" style={{ color: l.change4w > 0 ? "var(--good)" : l.change4w < 0 ? "var(--bad)" : "var(--muted)" }}>{l.change4w > 0 ? "+" : ""}{l.change4w} kg / 4 wk</p>}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {recent.length > 0 && (
        <section className="card">
          <p className="label mb-2">Recent workouts</p>
          {recent.map((r) => {
            const s = r.summary as Summary | null;
            return (
              <div key={r.id} className="flex justify-between gap-3 border-b border-line py-1.5 text-sm last:border-0">
                <span>
                  {dayLabel(ymdIST(new Date(r.started_at)), { weekday: "short", day: "numeric", month: "short" })} · {r.title ?? "Workout"}
                </span>
                <span className="shrink-0 text-muted">{s ? `${s.sets} sets · ${s.minutes} min${s.prs?.length ? " · 🏆" : ""}` : ""}</span>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
