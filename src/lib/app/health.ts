import "server-only";
import { adminClient } from "../supabase/admin";
import { healthDays } from "../life/data";
import { addDays, istInstant, weekStartIST, ymdIST } from "../life/format";
import { vitalDays, type VitalDayOut } from "./dashboard";
import { brief } from "../life/data";
import { dayBounds, dayStats, getProfile, trainingCounts, weightSeries } from "../health/stats";

/** The native Health tab: today at a glance. Logging is a message to Martha; only water is a tap. */
export type AppHealth = {
  day: string;
  vitals: { recovery: number | null; sleepHours: number | null; sleepPerf: number | null; strain: number | null; hrv: number | null; restingHr: number | null; steps: number | null; scored: boolean; day: string | null };
  water: { ml: number; targetMl: number; glassMl: number; glasses: number; goalGlasses: number };
  food: { kcal: number; kcalTarget: number; protein: number; proteinTarget: number; meals: { id: string; at: string; text: string; kcal: number | null }[] };
  training: { today: string | null; gym: number; gymGoal: number; sport: number; sportGoal: number; active: boolean; recent: { day: string; kind: string; minutes: number | null }[] };
  weight: { latest: number | null; start: number | null; target: number | null; points: { day: string; kg: number }[] };
  week: { day: string; kcal: number; burned: number | null; waterMl: number; recovery: number | null }[];
  goal: string | null;
  review: string | null;
  /** Last 7 days of Whoop numbers, oldest first (dials, bars, HRV and heart-rate lines). */
  days: VitalDayOut[];
  sleepNeed: number | null;
  /** Martha's line for the top card: today's brief headline. */
  martha: string | null;
};

const DOW = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const n = (v: unknown) => (v == null ? null : Number(v));
const r1 = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10);
const GLASS = 250;

export async function buildHealth(): Promise<AppHealth> {
  const d = adminClient();
  const today = ymdIST();
  const ws = weekStartIST();
  const { start, end } = dayBounds(today);
  type DB = Parameters<typeof healthDays>[0];
  const [vitals, profile, week, weights, meals, plans, review, training, water] = await Promise.all([
    healthDays(d as unknown as DB, 7),
    getProfile(d),
    dayStats(d, ws, addDays(ws, 6)),
    weightSeries(d, 120),
    d.from("meals").select("id, eaten_at, description, est_calories").gte("eaten_at", start).lt("eaten_at", end).order("eaten_at"),
    d.from("health_plans").select("kind, days").eq("active", true),
    d.from("health_reviews").select("summary").order("week_start", { ascending: false }).limit(1).maybeSingle(),
    d.from("training_sessions").select("id").eq("status", "active").maybeSingle(),
    d.from("water_log").select("ml").gte("drank_at", istInstant(today, "00:00")),
  ]);
  // Steps come from Apple Health via the iPhone app (null until it has synced).
  const b = await brief(d as unknown as DB).catch(() => null);
  const { data: stepRow } = await d.from("health_daily").select("steps").eq("day", today).maybeSingle();

  const v = vitals.find((x) => x.day === today) ?? null;
  const scored = v?.recovery_pct != null;
  const t = week.find((x) => x.day === today);
  const counts = trainingCounts(week.filter((x) => x.day <= today));
  const dow = DOW[(new Date(`${today}T12:00:00+05:30`).getUTCDay() + 6) % 7];
  const workout = (plans.data ?? []).find((p) => p.kind === "workout");
  const session = (workout?.days as Record<string, string> | undefined)?.[dow] ?? null;
  const ml = (water.data ?? []).reduce((s, r) => s + Number(r.ml ?? 0), 0);
  const wts = weights.filter((w) => w.weight_kg != null).map((w) => ({ day: w.measured_on as string, kg: Number(w.weight_kg) }));

  return {
    day: today,
    vitals: {
      recovery: n(v?.recovery_pct),
      sleepHours: r1(n(v?.sleep_hours)),
      sleepPerf: n(v?.sleep_performance_pct),
      strain: r1(n(v?.day_strain)),
      hrv: n(v?.hrv_ms),
      restingHr: n(v?.resting_hr),
      steps: n((stepRow as { steps?: number | null } | null)?.steps),
      scored,
      day: v?.day ?? null,
    },
    water: { ml, targetMl: profile.water_ml, glassMl: GLASS, glasses: Math.floor(ml / GLASS), goalGlasses: Math.ceil(profile.water_ml / GLASS) },
    food: {
      kcal: Math.round(t?.kcal_in ?? 0),
      kcalTarget: profile.calories_kcal ?? 2200,
      protein: Math.round(t?.protein_g ?? 0),
      proteinTarget: profile.protein_g ?? 120,
      meals: (meals.data ?? []).map((m) => ({ id: m.id as string, at: new Date(m.eaten_at as string).toISOString(), text: (m.description as string) ?? "Meal", kcal: n(m.est_calories) })),
    },
    training: {
      today: session,
      gym: counts.gym,
      gymGoal: profile.training_days.gym ?? 4,
      sport: counts.sport,
      sportGoal: profile.training_days.sport ?? 2,
      active: !!training.data,
      recent: week.filter((x) => x.day <= today).flatMap((x) => x.workouts.map((w) => ({ day: x.day, kind: w.kind, minutes: w.minutes }))).slice(-5).reverse(),
    },
    weight: { latest: wts.at(-1)?.kg ?? null, start: wts[0]?.kg ?? null, target: profile.target_weight_kg, points: wts.slice(-30) },
    week: week.map((x) => ({ day: x.day, kcal: Math.round(x.kcal_in), burned: x.kcal_burned == null ? null : Math.round(x.kcal_burned), waterMl: x.water_ml, recovery: x.recovery_pct })),
    goal: profile.confirmed_at ? profile.goal_summary : null,
    review: (review.data?.summary as string | undefined)?.slice(0, 600) ?? null,
    days: vitalDays(vitals),
    sleepNeed: r1(n((v as { sleep_need_hours?: number | null } | null)?.sleep_need_hours)),
    martha: b?.body?.headline ?? null,
  };
}
