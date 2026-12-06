import { Suspense } from "react";
import { Loading } from "@/components/Loading";
import { PageHeader, Section, Empty } from "@/components/ui/Page";
import { Ring, Bar } from "@/components/ui/Ring";
import { Submit } from "@/components/ui/Submit";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { db, healthDays } from "@/lib/life/data";
import { dayLabel, ymdIST } from "@/lib/life/format";
import { daysAgoISO, fmtDay, fmtTime, todayRange } from "@/lib/time";
import { captureMeal, captureWorkout } from "../life-actions";

const recColor = (v: number | null) => (v == null ? "var(--line)" : v >= 67 ? "var(--good)" : v >= 34 ? "var(--warn)" : "var(--bad)");

async function HealthContent() {
  const d = await db();
  const { start } = todayRange();
  const [days, { data: workouts }, { data: meals }, { data: nutrition }, { data: ideal }] = await Promise.all([
    healthDays(d, 14),
    d.from("workouts").select("id, started_at, kind, duration_min, strain").gte("started_at", daysAgoISO(7)).order("started_at", { ascending: false }),
    d.from("meals").select("id, eaten_at, description, est_calories, protein_g").gte("eaten_at", start).order("eaten_at"),
    d.from("settings").select("value").eq("key", "nutrition").maybeSingle(),
    d.from("settings").select("value").eq("key", "ideal_week").maybeSingle(),
  ]);
  const today = days.at(-1)?.day === ymdIST() ? days.at(-1) : null;
  const proteinTarget = Number((nutrition?.value as { protein_g?: number } | null)?.protein_g ?? 120);
  const protein = (meals ?? []).reduce((s, m) => s + (m.protein_g ?? 0), 0);
  const kcal = (meals ?? []).reduce((s, m) => s + (m.est_calories ?? 0), 0);
  const sessions = new Set((workouts ?? []).map((w) => ymdIST(new Date(w.started_at)))).size;
  const training = (ideal?.value as { training?: string } | null)?.training;

  return (
    <>
      <PageHeader
        title="Health"
        sub={training ? `Your training: ${training}` : "Recovery, training and food, with Martha as your coach."}
        right={
          <OpenMartha className="btn" send prompt="Coach me: given my recovery and this week so far, what should I do for training and food today?">
            Coach me today
          </OpenMartha>
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card flex flex-col items-center gap-4 py-6 lg:row-span-2">
          <Ring value={today?.recovery_pct ?? null} size={180} stroke={14} sub="recovery today" />
          <div className="grid w-full grid-cols-3 gap-2 text-center">
            <div>
              <p className="big text-xl">{today?.sleep_hours ? `${Math.round(today.sleep_hours * 10) / 10}h` : "—"}</p>
              <p className="label">Sleep</p>
            </div>
            <div>
              <p className="big text-xl">{days.at(-1)?.day_strain ?? "—"}</p>
              <p className="label">Strain</p>
            </div>
            <div>
              <p className="big text-xl">{today?.hrv_ms ? Math.round(today.hrv_ms) : "—"}</p>
              <p className="label">HRV</p>
            </div>
          </div>
          <div className="w-full">
            <p className="label mb-2">Last 14 days</p>
            {days.length ? (
              <div className="flex h-16 items-end gap-1">
                {days.map((h) => (
                  <div key={h.day} className="flex-1 rounded-sm" title={`${fmtDay(h.day)}: ${h.recovery_pct ?? "?"}%`} style={{ height: `${Math.max(6, h.recovery_pct ?? 6)}%`, background: recColor(h.recovery_pct) }} />
                ))}
              </div>
            ) : (
              <Empty>Whoop data appears here once it&apos;s connected.</Empty>
            )}
          </div>
        </section>

        <Section title="Food today">
          <div className="flex items-end justify-between">
            <p className="big text-3xl">
              {Math.round(protein)}
              <span className="text-base text-muted">/{proteinTarget}g protein</span>
            </p>
            <p className="text-sm text-muted">{kcal ? `${kcal} kcal` : ""}</p>
          </div>
          <Bar value={(protein / proteinTarget) * 100} color="var(--fitness)" className="mt-2" />
          <ul className="mt-3">
            {(meals ?? []).map((m) => (
              <li key={m.id} className="row text-sm">
                <span className="w-14 shrink-0 text-[11px] text-muted">{fmtTime(m.eaten_at)}</span>
                <span className="min-w-0 flex-1 truncate">{m.description}</span>
                <span className="text-[11px] text-muted">{m.protein_g ? `${Math.round(m.protein_g)}g` : ""}</span>
              </li>
            ))}
          </ul>
          <form action={captureMeal} className="mt-3 flex gap-2">
            <input name="description" required placeholder="What did you eat?" className="field flex-1" aria-label="Meal" />
            <input name="protein_g" inputMode="decimal" placeholder="g" className="field w-16" aria-label="Protein grams" />
            <Submit className="btn-quiet">Log</Submit>
          </form>
          <p className="mt-2 text-[11px] text-muted">Or tell Martha (&quot;dal, two rotis, salad&quot;) and she&apos;ll estimate the protein.</p>
        </Section>

        <Section title={`Training · ${sessions} days this week`}>
          {workouts?.length ? (
            <ul>
              {workouts.map((w) => (
                <li key={w.id} className="row text-sm">
                  <span className="w-20 shrink-0 text-[11px] text-muted">{dayLabel(ymdIST(new Date(w.started_at)), { weekday: "short", day: "numeric" })}</span>
                  <span className="min-w-0 flex-1 truncate capitalize">{w.kind ?? "Workout"}</span>
                  <span className="text-[11px] text-muted">{[w.duration_min ? `${w.duration_min} min` : null, w.strain ? `strain ${w.strain}` : null].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No workouts in the last 7 days.</Empty>
          )}
          <form action={captureWorkout} className="mt-3 flex gap-2">
            <input name="kind" required placeholder="e.g. Strength" className="field flex-1" aria-label="Workout" />
            <input name="minutes" inputMode="numeric" placeholder="min" className="field w-16" aria-label="Minutes" />
            <Submit className="btn-quiet">Log</Submit>
          </form>
        </Section>
      </div>
    </>
  );
}

export default function HealthPage() {
  return (
    <Suspense fallback={<Loading />}>
      <HealthContent />
    </Suspense>
  );
}
