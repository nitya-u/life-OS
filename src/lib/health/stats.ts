import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, ymdIST } from "../life/format";

type DB = SupabaseClient;

export type FitnessProfile = {
  goal_summary: string | null;
  goal_type: string | null;
  target_weight_kg: number | null;
  target_body_fat_pct: number | null;
  target_date: string | null;
  height_cm: number | null;
  birth_year: number | null;
  sex: string | null;
  activity_note: string | null;
  calories_kcal: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  water_ml: number;
  training_days: { gym?: number; sport?: number };
  diet_style: string | null;
  constraints_note: string | null;
  water_reminders: boolean;
  water_window: { from: string; to: string; every_min: number };
  confirmed_at: string | null;
};

const DEFAULT_PROFILE: FitnessProfile = {
  goal_summary: null,
  goal_type: null,
  target_weight_kg: null,
  target_body_fat_pct: null,
  target_date: null,
  height_cm: null,
  birth_year: null,
  sex: "male",
  activity_note: null,
  calories_kcal: null,
  protein_g: 120,
  carbs_g: null,
  fat_g: null,
  water_ml: 3500,
  training_days: { gym: 4, sport: 2 },
  diet_style: null,
  constraints_note: null,
  water_reminders: true,
  water_window: { from: "09:00", to: "22:00", every_min: 90 },
  confirmed_at: null,
};

export async function getProfile(db: DB): Promise<FitnessProfile> {
  const { data } = await db.from("fitness_profile").select("*").eq("id", 1).maybeSingle();
  return { ...DEFAULT_PROFILE, ...(data ?? {}) } as FitnessProfile;
}

/** IST day bounds as ISO instants. */
export function dayBounds(ymd: string) {
  const start = new Date(`${ymd}T00:00:00+05:30`);
  return { start: start.toISOString(), end: new Date(start.getTime() + 86_400_000).toISOString() };
}

export const isSport = (kind: string | null | undefined) => /pickle|tennis|badminton|squash|padel|football|soccer|cricket|basketball|sport|golf|swim/i.test(kind ?? "");
export const isGym = (kind: string | null | undefined) => /strength|weight|gym|functional|crossfit|powerlift|bodybuild|push|pull|legs|upper|lower/i.test(kind ?? "");

export type DayStat = {
  day: string;
  kcal_in: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  meals: number;
  water_ml: number;
  kcal_burned: number | null;
  recovery_pct: number | null;
  sleep_hours: number | null;
  strain: number | null;
  hrv_ms: number | null;
  workouts: { kind: string; minutes: number | null; strain: number | null }[];
};

/** One row per IST day from `from` to `to` inclusive: food, water, Whoop and workouts together. */
export async function dayStats(db: DB, from: string, to: string): Promise<DayStat[]> {
  const start = dayBounds(from).start;
  const end = dayBounds(to).end;
  const [{ data: meals }, { data: water }, { data: daily }, { data: workouts }] = await Promise.all([
    db.from("meals").select("eaten_at, est_calories, protein_g, carbs_g, fat_g").gte("eaten_at", start).lt("eaten_at", end),
    db.from("water_log").select("drank_at, ml").gte("drank_at", start).lt("drank_at", end),
    db.from("health_daily").select("day, recovery_pct, sleep_hours, day_strain, hrv_ms, kcal_burned").gte("day", from).lte("day", to),
    db.from("workouts").select("started_at, kind, sport, duration_min, strain").gte("started_at", start).lt("started_at", end),
  ]);
  const days: DayStat[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const h = (daily ?? []).find((x) => x.day === d);
    days.push({ day: d, kcal_in: 0, protein_g: 0, carbs_g: 0, fat_g: 0, meals: 0, water_ml: 0, kcal_burned: h?.kcal_burned ?? null, recovery_pct: h?.recovery_pct ?? null, sleep_hours: h?.sleep_hours ?? null, strain: h?.day_strain ?? null, hrv_ms: h?.hrv_ms ?? null, workouts: [] });
    if (days.length > 120) break;
  }
  const at = (iso: string) => days.find((x) => x.day === ymdIST(new Date(iso)));
  for (const m of meals ?? []) {
    const d = at(m.eaten_at);
    if (!d) continue;
    d.meals++;
    d.kcal_in += m.est_calories ?? 0;
    d.protein_g += m.protein_g ?? 0;
    d.carbs_g += m.carbs_g ?? 0;
    d.fat_g += m.fat_g ?? 0;
  }
  for (const w of water ?? []) {
    const d = at(w.drank_at);
    if (d) d.water_ml += w.ml;
  }
  for (const w of workouts ?? []) {
    const d = at(w.started_at);
    if (d) d.workouts.push({ kind: w.sport ?? w.kind ?? "workout", minutes: w.duration_min, strain: w.strain });
  }
  for (const d of days) {
    d.protein_g = Math.round(d.protein_g);
    d.carbs_g = Math.round(d.carbs_g);
    d.fat_g = Math.round(d.fat_g);
  }
  return days;
}

/** Counts training days by type: a day with any gym session counts once, same for sport. */
export function trainingCounts(days: DayStat[]) {
  let gym = 0;
  let sport = 0;
  let other = 0;
  for (const d of days) {
    if (!d.workouts.length) continue;
    const s = d.workouts.some((w) => isSport(w.kind));
    const g = d.workouts.some((w) => isGym(w.kind));
    if (s) sport++;
    if (g) gym++;
    if (!s && !g) other++;
  }
  return { gym, sport, other };
}

export async function weightSeries(db: DB, days = 180) {
  const { data } = await db.from("body_metrics").select("measured_on, weight_kg, body_fat_pct, muscle_kg, waist_cm, source").gte("measured_on", addDays(ymdIST(), -days)).order("measured_on");
  return data ?? [];
}

/** Everything Martha needs to coach a week, compact enough for a prompt. */
export async function weekSummary(db: DB, weekStart: string) {
  const to = addDays(weekStart, 6) > ymdIST() ? ymdIST() : addDays(weekStart, 6);
  const [profile, days, weights, plans] = await Promise.all([
    getProfile(db),
    dayStats(db, weekStart, to),
    weightSeries(db, 120),
    db.from("health_plans").select("kind, title, body, days, created_at").eq("active", true),
  ]);
  const logged = days.filter((d) => d.meals > 0);
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
  return {
    week_start: weekStart,
    through: to,
    profile,
    training: trainingCounts(days),
    averages: {
      kcal_in_logged_days: avg(logged.map((d) => d.kcal_in)),
      protein_logged_days: avg(logged.map((d) => d.protein_g)),
      kcal_burned: avg(days.flatMap((d) => (d.kcal_burned ? [d.kcal_burned] : []))),
      water_ml: avg(days.map((d) => d.water_ml)),
      recovery: avg(days.flatMap((d) => (d.recovery_pct != null ? [d.recovery_pct] : []))),
      sleep_hours: (() => {
        const xs = days.flatMap((d) => (d.sleep_hours ? [d.sleep_hours] : []));
        return xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null;
      })(),
    },
    days_with_meals_logged: logged.length,
    days,
    weights: weights.slice(-12),
    plans: plans.data ?? [],
  };
}
