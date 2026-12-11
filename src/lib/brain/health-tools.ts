import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { adminClient } from "../supabase/admin";
import { addDays, weekStartIST, ymdIST } from "../life/format";
import { getProfile, weekSummary, weightSeries } from "../health/stats";
import { writeHealthReview } from "../health/review";
import { logFromText, trainingDigest, trainingState } from "../health/training";

const nstr = { anyOf: [{ type: "string" }, { type: "null" }] } as const;
const nnum = { anyOf: [{ type: "number" }, { type: "null" }] } as const;

function obj(properties: Record<string, unknown>, required = Object.keys(properties)) {
  return { type: "object" as const, properties, required, additionalProperties: false };
}

/** Martha as health coach: goals, body metrics, water, plans and weekly reviews. */
export const HEALTH_TOOLS: Anthropic.Beta.BetaToolUnion[] = [
  {
    name: "fitness_profile",
    description:
      "Nitya's fitness goals, daily targets (calories, macros, water), constraints, whether he has confirmed them, recent weight, and the active workout and diet plans. Read this before any health or food advice. If confirmed is false, his goals came from old notes: ask him about them.",
    input_schema: obj({}),
  },
  {
    name: "save_fitness_profile",
    description:
      "Save Nitya's fitness goals and targets as he tells you (only the fields that changed; leave the rest null). Set confirmed true once he has agreed to the goals and targets. Work out calories and macros for him from his goal, weight, training and Whoop calories burned when he doesn't know them.",
    input_schema: obj(
      {
        goal_summary: { ...nstr, description: "His goals in his words" },
        goal_type: { anyOf: [{ type: "string", enum: ["fat_loss", "recomp", "muscle_gain", "performance", "maintain"] }, { type: "null" }] },
        target_weight_kg: nnum,
        target_body_fat_pct: nnum,
        target_date: { ...nstr, description: "YYYY-MM-DD" },
        height_cm: nnum,
        birth_year: nnum,
        calories_kcal: nnum,
        protein_g: nnum,
        carbs_g: nnum,
        fat_g: nnum,
        water_ml: nnum,
        gym_days: nnum,
        sport_days: nnum,
        diet_style: nstr,
        constraints_note: { ...nstr, description: "Injuries, foods to avoid, schedule limits" },
        water_reminders: { anyOf: [{ type: "boolean" }, { type: "null" }] },
        water_from: { ...nstr, description: "HH:MM IST, start of water reminders" },
        water_to: { ...nstr, description: "HH:MM IST, end of water reminders" },
        confirmed: { type: "boolean" },
      },
      ["confirmed"],
    ),
  },
  {
    name: "log_body_metric",
    description: "Log Nitya's weight, body fat, muscle or waist (from a scale, a body scan, or what he tells you).",
    input_schema: obj({ date: { ...nstr, description: "YYYY-MM-DD IST, null for today" }, weight_kg: nnum, body_fat_pct: nnum, muscle_kg: nnum, waist_cm: nnum, notes: nstr }),
  },
  {
    name: "log_water",
    description: "Log water Nitya drank. A glass is about 250 ml, a bottle about 750 ml.",
    input_schema: obj({ ml: { type: "number" } }),
  },
  {
    name: "save_health_plan",
    description:
      "Save Nitya's workout plan or diet plan (replaces the active one of that kind). Write the plan for his real life: his goals, schedule (morning gym, 4 gym + 2 pickleball days), home gym, constraints (left shoulder, L5-S1: no barbell squats) and vegetarian main meals. Body is markdown he reads on the Health page. Days maps mon..sun to one short line each.",
    input_schema: obj({
      kind: { type: "string", enum: ["workout", "diet"] },
      title: { type: "string" },
      body: { type: "string", description: "Markdown plan" },
      days: { type: "object", description: "mon..sun -> one line, e.g. {\"mon\": \"Push + abs A\"}; for diet, meal slots like {\"brunch\": \"...\"}", additionalProperties: { type: "string" } },
      reason: { ...nstr, description: "What changed and why, for a new version" },
    }),
  },
  {
    name: "health_week",
    description: "Nitya's health for a week: day by day calories in (logged meals), protein, water, Whoop calories burned, recovery, sleep, strain, workouts, gym vs sport days, weight trend and active plans. weeks_ago 0 = this week.",
    input_schema: obj({ weeks_ago: { type: "number" } }),
  },
  {
    name: "review_health_week",
    description: "Write Nitya's weekly health review (what happened vs goals, and 2-4 changes for next week) and save it on the Health page. Use when he asks how his week went or for changes.",
    input_schema: obj({ weeks_ago: { type: "number" } }),
  },
  {
    name: "gym_log",
    description:
      "Training mode: log gym sets as Nitya says them, in his words (e.g. 'lat pulldown 50 kg for 10, 10 and 9', 'same again', 'switch to face pulls', 'done with the workout'). Starts a workout session if none is running. Pass what he said nearly verbatim; it returns what was logged and what to aim for.",
    input_schema: obj({ said: { type: "string" } }),
  },
  {
    name: "training_progress",
    description:
      "His logged gym training over the last 8 weeks: weekly sets per body part vs targets (focus: abs, shoulders, arms), estimated 1-rep max per lift and 4-week change, stalled lifts, new bests, recent sessions and suggested next steps. Use for progression advice and long-term guidance.",
    input_schema: obj({}),
  },
];

const HEALTH_NAMES = new Set(HEALTH_TOOLS.map((t) => ("name" in t ? t.name : "")));
export const isHealthTool = (name: string) => HEALTH_NAMES.has(name);

type Input = Record<string, unknown>;
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const hhmm = (v: unknown) => (typeof v === "string" && /^\d{1,2}:\d{2}$/.test(v.trim()) ? v.trim().padStart(5, "0") : null);

export async function runHealthTool(name: string, input: Input): Promise<string> {
  const db = adminClient();
  switch (name) {
    case "fitness_profile": {
      const [profile, weights, plans, review] = await Promise.all([
        getProfile(db),
        weightSeries(db, 365),
        db.from("health_plans").select("kind, title, body, days, created_at").eq("active", true),
        db.from("health_reviews").select("week_start, summary, suggestions").order("week_start", { ascending: false }).limit(1).maybeSingle(),
      ]);
      return JSON.stringify({ profile, confirmed: !!profile.confirmed_at, weights: weights.slice(-10), plans: plans.data ?? [], last_review: review.data ?? null });
    }
    case "save_fitness_profile": {
      const p = await getProfile(db);
      const patch: Record<string, unknown> = { id: 1, updated_at: new Date().toISOString() };
      for (const k of ["goal_summary", "goal_type", "target_date", "diet_style", "constraints_note"]) if (s(input[k])) patch[k] = s(input[k]);
      for (const k of ["target_weight_kg", "target_body_fat_pct", "height_cm"]) if (n(input[k]) != null) patch[k] = n(input[k]);
      for (const k of ["birth_year", "calories_kcal", "protein_g", "carbs_g", "fat_g", "water_ml"]) if (n(input[k]) != null) patch[k] = Math.round(n(input[k])!);
      if (n(input.gym_days) != null || n(input.sport_days) != null) patch.training_days = { gym: n(input.gym_days) ?? p.training_days.gym ?? 4, sport: n(input.sport_days) ?? p.training_days.sport ?? 2 };
      if (typeof input.water_reminders === "boolean") patch.water_reminders = input.water_reminders;
      if (hhmm(input.water_from) || hhmm(input.water_to)) patch.water_window = { ...p.water_window, from: hhmm(input.water_from) ?? p.water_window.from, to: hhmm(input.water_to) ?? p.water_window.to };
      if (input.confirmed === true) patch.confirmed_at = new Date().toISOString();
      const { error } = await db.from("fitness_profile").upsert(patch);
      if (error) throw error;
      // Keep the old nutrition setting in step for anything still reading it.
      if (patch.protein_g) await db.from("settings").upsert({ key: "nutrition", value: { protein_g: patch.protein_g, calories_kcal: patch.calories_kcal ?? p.calories_kcal } });
      return input.confirmed === true ? "Saved and confirmed." : "Saved.";
    }
    case "log_body_metric": {
      const row = { measured_on: s(input.date) ?? ymdIST(), weight_kg: n(input.weight_kg), body_fat_pct: n(input.body_fat_pct), muscle_kg: n(input.muscle_kg), waist_cm: n(input.waist_cm), notes: s(input.notes), source: "chat" };
      if (row.weight_kg == null && row.body_fat_pct == null && row.muscle_kg == null && row.waist_cm == null) return "Nothing to log: give a weight, body fat, muscle or waist.";
      const { error } = await db.from("body_metrics").insert(row);
      if (error) throw error;
      const prev = (await weightSeries(db, 365)).filter((w) => w.weight_kg != null && w.measured_on < row.measured_on).at(-1);
      return row.weight_kg != null && prev?.weight_kg ? `Logged. ${row.weight_kg} kg vs ${prev.weight_kg} kg on ${prev.measured_on}.` : "Logged.";
    }
    case "log_water": {
      const ml = Math.round(n(input.ml) ?? 250);
      const { error } = await db.from("water_log").insert({ ml: Math.min(3000, Math.max(1, ml)), source: "chat" });
      if (error) throw error;
      const start = new Date(`${ymdIST()}T00:00:00+05:30`).toISOString();
      const [{ data }, p] = await Promise.all([db.from("water_log").select("ml").gte("drank_at", start), getProfile(db)]);
      const total = (data ?? []).reduce((a, b) => a + b.ml, 0);
      return `Logged ${ml} ml. ${Math.round(total / 100) / 10} L of ${Math.round(p.water_ml / 100) / 10} L today.`;
    }
    case "save_health_plan": {
      const kind = input.kind === "diet" ? "diet" : "workout";
      await db.from("health_plans").update({ active: false }).eq("kind", kind).eq("active", true);
      const { error } = await db.from("health_plans").insert({ kind, title: String(input.title ?? (kind === "diet" ? "Diet plan" : "Workout plan")), body: String(input.body ?? ""), days: (input.days as object) ?? {}, reason: s(input.reason), active: true });
      if (error) throw error;
      return `Saved the ${kind} plan. It's on the Health page now.`;
    }
    case "health_week": {
      const weekStart = addDays(weekStartIST(), -7 * Math.max(0, Math.round(n(input.weeks_ago) ?? 0)));
      return JSON.stringify(await weekSummary(db, weekStart));
    }
    case "gym_log": {
      const said = s(input.said);
      if (!said) return "Tell me the exercise, weight and reps.";
      const r = await logFromText(said, "chat");
      const st = await trainingState();
      return [r.text, st.current?.target ? `Next for ${st.current.name}: ${st.current.target}` : null, r.finished ? `Workout saved: ${r.finished.sets} sets, ${r.finished.minutes} min${r.finished.prs.length ? `, new bests: ${r.finished.prs.join("; ")}` : ""}.` : null].filter(Boolean).join(" ");
    }
    case "training_progress":
      return JSON.stringify(await trainingDigest());
    case "review_health_week": {
      const weekStart = addDays(weekStartIST(), -7 * Math.max(0, Math.round(n(input.weeks_ago) ?? 0)));
      return JSON.stringify(await writeHealthReview(weekStart));
    }
    default:
      throw new Error(`Unknown tool ${name}`);
  }
}
