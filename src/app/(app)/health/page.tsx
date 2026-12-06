import { Suspense } from "react";
import { Loading } from "@/components/Loading";
import { serverClient } from "@/lib/supabase/server";
import { daysAgoISO, fmtDay, fmtTime, todayRange } from "@/lib/time";

async function HealthContent() {
  const db = await serverClient();
  const { start } = todayRange();
  const weekAgo = daysAgoISO(7);
  const [{ data: days }, { data: workouts }, { data: meals }] = await Promise.all([
    db.from("health_daily").select("day, recovery_pct, sleep_hours, day_strain").order("day", { ascending: false }).limit(7),
    db.from("workouts").select("id, started_at, kind, duration_min, strain").gte("started_at", weekAgo).order("started_at", { ascending: false }),
    db.from("meals").select("id, eaten_at, description, est_calories, protein_g").gte("eaten_at", start).order("eaten_at"),
  ]);
  const activeDays = new Set((workouts ?? []).map((w) => w.started_at.slice(0, 10))).size;
  const kcal = (meals ?? []).reduce((s, m) => s + (m.est_calories ?? 0), 0);
  const protein = (meals ?? []).reduce((s, m) => s + (m.protein_g ?? 0), 0);

  return (
    <>
      <h1 className="text-2xl font-semibold">Health</h1>
      <section className="grid grid-cols-3 gap-3 text-center">
        <div className="card">
          <p className="text-2xl font-semibold">{days?.[0]?.recovery_pct ?? "—"}</p>
          <p className="text-xs text-slate-500">Recovery %</p>
        </div>
        <div className="card">
          <p className="text-2xl font-semibold">{activeDays}/7</p>
          <p className="text-xs text-slate-500">Workout days</p>
        </div>
        <div className="card">
          <p className="text-2xl font-semibold">{kcal || "—"}</p>
          <p className="text-xs text-slate-500">kcal today</p>
        </div>
      </section>

      <section className="card">
        <h2 className="text-sm font-semibold text-slate-500">Meals today {protein ? `· ${Math.round(protein)}g protein` : ""}</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {(meals ?? []).map((m) => (
            <li key={m.id}>
              <span className="text-slate-500">{fmtTime(m.eaten_at)}</span> {m.description}
              {m.est_calories ? <span className="text-slate-400"> · ~{m.est_calories} kcal</span> : null}
            </li>
          ))}
          {!meals?.length && <li className="text-slate-500">Nothing logged. Tell the chat bar what you ate.</li>}
        </ul>
      </section>

      <section className="card">
        <h2 className="text-sm font-semibold text-slate-500">This week</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {(workouts ?? []).map((w) => (
            <li key={w.id}>
              {fmtDay(w.started_at)} · {w.kind ?? "Workout"}
              {w.duration_min ? ` · ${w.duration_min} min` : ""}
              {w.strain ? ` · strain ${w.strain}` : ""}
            </li>
          ))}
          {!workouts?.length && <li className="text-slate-500">No workouts yet. Whoop sync arrives in Week 3; log one in chat meanwhile.</li>}
        </ul>
      </section>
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
