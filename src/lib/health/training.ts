import "server-only";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { adminClient } from "../supabase/admin";
import { claude, FALLBACK } from "../brain/claude";
import { env } from "../env";
import { ymdIST } from "../life/format";
import { dayBounds, getProfile } from "./stats";
import { MUSCLES, WEEKLY_SET_TARGETS, e1rm, muscleSets, nextTarget, planForDay, resolveExercise, setLabel, type PlannedExercise, type ProgressSet } from "./exercises";
import { quickParse } from "./quick-parse";

type DB = ReturnType<typeof adminClient>;

const DOW = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
export const dowIST = (d = new Date()) => DOW[(new Date(`${ymdIST(d)}T12:00:00+05:30`).getUTCDay() + 6) % 7];

export type TrainingSet = { id: string; exercise: string; exercise_key: string; muscles: string[]; reps: number | null; weight_kg: number | null; seconds: number | null; side: string | null; rest_before_s: number | null; created_at: string; note: string | null };
export type TrainingSession = { id: string; started_at: string; ended_at: string | null; status: string; title: string | null; plan_day: string | null; current_exercise: string | null; set_started_at: string | null; rest_started_at: string | null; summary: Summary | null };
export type Summary = { minutes: number; sets: number; volume_kg: number; exercises: number; muscles: Record<string, number>; prs: string[]; avg_rest_s: number | null; long_rests: number };

export type ExerciseInfo = { key: string; name: string; planned: PlannedExercise | null; last: { date: string; sets: string[] } | null; target: string | null; targetWeight: number | null; targetReps: number | null };

export type TrainingState = {
  session: TrainingSession | null;
  sets: TrainingSet[];
  planTitle: string | null;
  plan: PlannedExercise[];
  current: ExerciseInfo | null;
  water: { ml: number; target: number };
};

const num = (v: unknown) => (v == null ? null : Number(v));
const toSet = (s: Record<string, unknown>): TrainingSet => ({ ...(s as TrainingSet), weight_kg: num(s.weight_kg), reps: num(s.reps), seconds: num(s.seconds) });

async function activeSession(db: DB): Promise<TrainingSession | null> {
  const { data } = await db.from("training_sessions").select("*").eq("status", "active").maybeSingle();
  if (!data) return null;
  // Forgot to press Finish: close it 2 hours after the last activity.
  const { data: last } = await db.from("training_sets").select("created_at").eq("session_id", data.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const lastAt = new Date(last?.created_at ?? data.started_at).getTime();
  if (Date.now() - lastAt > 2 * 3600_000) {
    await finishSession(data.id, new Date(lastAt + 60_000));
    return null;
  }
  return data as TrainingSession;
}

async function todaysPlan(db: DB) {
  const { data } = await db.from("health_plans").select("body, days").eq("kind", "workout").eq("active", true).maybeSingle();
  if (!data) return { title: null, exercises: [] as PlannedExercise[] };
  const dow = dowIST();
  const p = planForDay(String(data.body ?? ""), dow);
  const dayLine = (data.days as Record<string, string> | null)?.[dow] ?? null;
  return { title: p.title ?? dayLine, exercises: p.exercises };
}

/** What he did last time on this exercise (an earlier session), and what to aim for now. */
export async function exerciseInfo(db: DB, name: string, plan: PlannedExercise[], sessionId?: string | null): Promise<ExerciseInfo> {
  const ex = resolveExercise(name);
  const planned = plan.find((p) => p.key === ex.key) ?? null;
  let q = db.from("training_sets").select("session_id, reps, weight_kg, seconds, created_at").eq("exercise_key", ex.key).order("created_at", { ascending: false }).limit(40);
  if (sessionId) q = q.neq("session_id", sessionId);
  const { data } = await q;
  const rows = (data ?? []).map((r) => ({ ...r, reps: num(r.reps), weight_kg: num(r.weight_kg), seconds: num(r.seconds) }));
  const lastSession = rows[0]?.session_id ?? null;
  const lastSets = rows.filter((r) => r.session_id === lastSession).reverse();
  const t = lastSets.length ? nextTarget(lastSets, planned?.reps ?? "") : null;
  return {
    key: ex.key,
    name: planned?.name ?? ex.name,
    planned,
    last: lastSets.length ? { date: ymdIST(new Date(lastSets[0].created_at)), sets: lastSets.map(setLabel) } : null,
    target: t?.text ?? (planned ? `First time logging this: ${planned.sets} sets of ${planned.reps}. Pick a weight you could do 2 more reps with.` : null),
    targetWeight: t?.weight_kg ?? null,
    targetReps: t?.reps ?? (Number(planned?.reps.split("-").pop()) || null),
  };
}

export async function trainingState(): Promise<TrainingState> {
  const db = adminClient();
  const { start, end } = dayBounds(ymdIST());
  const [session, plan, profile, { data: water }] = await Promise.all([
    activeSession(db),
    todaysPlan(db),
    getProfile(db),
    db.from("water_log").select("ml").gte("drank_at", start).lt("drank_at", end),
  ]);
  const { data: sets } = session ? await db.from("training_sets").select("*").eq("session_id", session.id).order("created_at") : { data: [] };
  const current = session?.current_exercise ? await exerciseInfo(db, session.current_exercise, plan.exercises, session.id) : null;
  return {
    session,
    sets: (sets ?? []).map(toSet),
    planTitle: plan.title,
    plan: plan.exercises,
    current,
    water: { ml: (water ?? []).reduce((a, b) => a + b.ml, 0), target: profile.water_ml },
  };
}

export async function startSession(): Promise<TrainingSession> {
  const db = adminClient();
  const existing = await activeSession(db);
  if (existing) return existing;
  const plan = await todaysPlan(db);
  const first = plan.exercises.find((e) => e.key !== "band-warmup") ?? plan.exercises[0];
  const { data, error } = await db
    .from("training_sessions")
    .insert({ title: plan.title, plan_day: dowIST(), current_exercise: first?.name ?? null })
    .select("*")
    .single();
  if (error) throw error;
  return data as TrainingSession;
}

async function requireSession(db: DB) {
  return (await activeSession(db)) ?? (await startSession());
}

export async function switchExercise(name: string) {
  const db = adminClient();
  const s = await requireSession(db);
  const info = await exerciseInfo(db, name, (await todaysPlan(db)).exercises);
  await db.from("training_sessions").update({ current_exercise: info.name }).eq("id", s.id);
}

/** The big button: a set has started. Ends any rest. */
export async function beginSet() {
  const db = adminClient();
  const s = await requireSession(db);
  await db.from("training_sessions").update({ set_started_at: new Date().toISOString() }).eq("id", s.id);
}

/** The big button again: the set is over, rest starts. The set's numbers come from logSets. */
export async function endSet() {
  const db = adminClient();
  const s = await requireSession(db);
  await db.from("training_sessions").update({ rest_started_at: new Date().toISOString() }).eq("id", s.id);
}

export type SetInput = { exercise?: string | null; reps: number | null; weight_kg: number | null; seconds: number | null; count?: number; side?: string | null; muscles?: string[]; note?: string | null };

/** Records one or more sets. Uses the running set's start time and the rest before it when there is one. */
export async function logSets(items: SetInput[], source = "app"): Promise<TrainingSet[]> {
  const db = adminClient();
  const s = await requireSession(db);
  const { data: prev } = await db.from("training_sets").select("created_at").eq("session_id", s.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const now = Date.now();
  const rows: Record<string, unknown>[] = [];
  let exerciseName = s.current_exercise;
  for (const it of items) {
    const name = it.exercise?.trim() || exerciseName;
    if (!name) throw new Error("Which exercise? Pick one first.");
    exerciseName = name;
    const ex = resolveExercise(name, it.muscles ?? []);
    const shown = it.exercise ? ex.name : name;
    for (let i = 0; i < Math.min(10, Math.max(1, it.count ?? 1)); i++) {
      const first = rows.length === 0;
      const setStart = first && s.set_started_at ? new Date(s.set_started_at).getTime() : null;
      const restFrom = s.rest_started_at ? new Date(s.rest_started_at).getTime() : prev ? new Date(prev.created_at).getTime() : null;
      rows.push({
        session_id: s.id,
        exercise: shown,
        exercise_key: ex.key,
        muscles: ex.muscles,
        reps: it.reps != null ? Math.round(it.reps) : null,
        weight_kg: it.weight_kg,
        seconds: it.seconds != null ? Math.round(it.seconds) : null,
        side: it.side ?? null,
        note: it.note ?? null,
        source,
        started_at: setStart ? new Date(setStart).toISOString() : null,
        ended_at: first && s.rest_started_at ? s.rest_started_at : null,
        rest_before_s: first && setStart && restFrom && setStart > restFrom ? Math.round((setStart - restFrom) / 1000) : null,
        created_at: new Date(now + rows.length).toISOString(),
      });
    }
  }
  if (!rows.length) return [];
  const { data, error } = await db.from("training_sets").insert(rows).select("*");
  if (error) throw error;
  await db
    .from("training_sessions")
    .update({ current_exercise: exerciseName, set_started_at: null, rest_started_at: s.rest_started_at ?? new Date().toISOString() })
    .eq("id", s.id);
  return (data ?? []).map(toSet);
}

export async function updateSet(id: string, patch: { reps?: number | null; weight_kg?: number | null; seconds?: number | null }) {
  await adminClient().from("training_sets").update(patch).eq("id", id);
}

export async function deleteSet(id: string) {
  await adminClient().from("training_sets").delete().eq("id", id);
}

export async function finishSession(id?: string, at = new Date()): Promise<Summary | null> {
  const db = adminClient();
  const sid = id ?? (await activeSession(db))?.id;
  if (!sid) return null;
  const { data: s } = await db.from("training_sessions").select("*").eq("id", sid).single();
  const { data: sets } = await db.from("training_sets").select("*").eq("session_id", sid).order("created_at");
  const list = (sets ?? []).map(toSet);
  if (!list.length) {
    await db.from("training_sessions").delete().eq("id", sid);
    return null;
  }
  const summary = await summarise(db, s as TrainingSession, list, at);
  // The Whoop workout recorded at the same time, if it has arrived.
  const from = new Date(new Date(s.started_at).getTime() - 30 * 60_000).toISOString();
  const { data: w } = await db.from("workouts").select("id").gte("started_at", from).lte("started_at", at.toISOString()).order("started_at").limit(1).maybeSingle();
  await db.from("training_sessions").update({ status: "done", ended_at: at.toISOString(), summary, set_started_at: null, rest_started_at: null, workout_id: w?.id ?? null }).eq("id", sid);
  return summary;
}

async function summarise(db: DB, s: TrainingSession, sets: TrainingSet[], at: Date): Promise<Summary> {
  const keys = [...new Set(sets.map((x) => x.exercise_key))];
  const { data: before } = await db.from("training_sets").select("exercise_key, reps, weight_kg, seconds").in("exercise_key", keys).lt("created_at", s.started_at);
  const prs: string[] = [];
  for (const k of keys) {
    const mine = sets.filter((x) => x.exercise_key === k);
    const best = Math.max(0, ...mine.map((x) => e1rm(x) ?? 0));
    const old = Math.max(0, ...(before ?? []).filter((x) => x.exercise_key === k).map((x) => e1rm({ reps: num(x.reps), weight_kg: num(x.weight_kg), seconds: null }) ?? 0));
    if (best && old && best > old) {
      const top = mine.reduce((a, b) => ((e1rm(b) ?? 0) > (e1rm(a) ?? 0) ? b : a));
      prs.push(`${top.exercise} ${setLabel(top)}`);
    }
  }
  const rests = sets.map((x) => x.rest_before_s).filter((x): x is number => x != null && x < 900);
  const ms = muscleSets(sets.map((x) => ({ ...x, session_id: s.id })));
  return {
    minutes: Math.round((at.getTime() - new Date(s.started_at).getTime()) / 60_000),
    sets: sets.length,
    volume_kg: Math.round(sets.reduce((a, x) => a + (x.weight_kg ?? 0) * (x.reps ?? 0), 0)),
    exercises: keys.length,
    muscles: Object.fromEntries(Object.entries(ms).map(([k, v]) => [k, Math.round(v * 10) / 10])),
    prs,
    avg_rest_s: rests.length ? Math.round(rests.reduce((a, b) => a + b, 0) / rests.length) : null,
    long_rests: rests.filter((r) => r > 150).length,
  };
}

// ── Conversational logging ──────────────────────────────────────────────────

const ParseSchema = z.object({
  items: z.array(
    z.object({
      kind: z.enum(["set", "switch", "undo", "finish", "water"]).describe("set = log set(s); switch = he moved to another exercise; undo = remove the last set; finish = workout over; water = he drank water"),
      exercise: z.string().nullable().describe("Exercise name as he'd call it, null = the current one"),
      count: z.number().describe("How many identical sets this describes (\"3 sets of 10\" = 3); 1 otherwise"),
      reps: z.number().nullable(),
      weight_kg: z.number().nullable().describe("In kg (convert lb). For dumbbells, the weight of one dumbbell. 0 for bodyweight"),
      seconds: z.number().nullable().describe("For timed holds like plank"),
      side: z.enum(["left", "right"]).nullable(),
      muscles: z.array(z.enum(MUSCLES)).describe("Primary muscles, only needed for an exercise not in the usual list"),
      note: z.string().nullable().describe("Anything else worth keeping, e.g. 'left shoulder twinged', 'last rep assisted'"),
      water_ml: z.number().nullable(),
    }),
  ),
});

export type LogReply = { text: string; logged: TrainingSet[]; finished?: Summary | null };

/**
 * One thing he said or typed between sets: "lat pulldown 50 for 10, 10 and 9", "same again",
 * "add 2.5", "switch to face pulls", "done". Shorthand is parsed here; the rest goes to a fast model.
 */
export async function logFromText(text: string, source = "app"): Promise<LogReply> {
  const db = adminClient();
  const state = await trainingState();
  const lastSet = state.sets.at(-1) ?? null;
  const sameExercise = lastSet && state.session?.current_exercise && lastSet.exercise === state.session.current_exercise ? lastSet : null;
  const quick = quickParse(text, sameExercise);
  if (quick) {
    const logged = await logSets(quick.map((q) => ({ ...q, exercise: null })), source);
    return { text: `Logged ${logged.map(setLabel).join(", ")}.`, logged };
  }
  const recent = state.sets.slice(-6).map((s) => `${s.exercise} ${setLabel(s)}`).join("; ");
  const res = await claude("training-log").beta.messages.parse({
    model: env.optional("TRAINING_MODEL") ?? "claude-haiku-5-5",
    max_tokens: 1500,
    ...FALLBACK,
    output_config: { format: betaZodOutputFormat(ParseSchema) },
    system:
      "You turn what Nitya says between gym sets into a structured log. He talks loosely: '50 for 10, 10 and 9' is three sets at 50 kg; 'add 2.5' means the last weight + 2.5 kg for the next set at the same reps; 'same' repeats the last set; 'each arm' or 'per side' is one set per side unless he says otherwise. Never invent numbers he didn't say or imply.",
    messages: [
      {
        role: "user",
        content: `Current exercise: ${state.session?.current_exercise ?? "none"}\nToday's plan: ${state.plan.map((p) => `${p.name} ${p.sets}x${p.reps}`).join("; ") || "none"}\nSets so far: ${recent || "none"}\n\nHe said: "${text.slice(0, 500)}"`,
      },
    ],
  });
  const items = res.parsed_output?.items ?? [];
  if (!items.length) return { text: "I didn't catch a set there. Try “50 kg for 10”.", logged: [] };
  const logged: TrainingSet[] = [];
  const notes: string[] = [];
  let finished: Summary | null | undefined;
  for (const it of items) {
    if (it.kind === "set") logged.push(...(await logSets([{ ...it, count: it.count }], source)));
    else if (it.kind === "switch" && it.exercise) {
      await switchExercise(it.exercise);
      notes.push(`On ${resolveExercise(it.exercise).name} now.`);
    } else if (it.kind === "undo") {
      const { data: last } = await db.from("training_sets").select("id").eq("session_id", state.session?.id ?? "").order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (last) await deleteSet(last.id);
      notes.push("Removed the last set.");
    } else if (it.kind === "water" && it.water_ml) {
      await db.from("water_log").insert({ ml: Math.min(3000, Math.round(it.water_ml)), source });
      notes.push(`Logged ${Math.round(it.water_ml)} ml water.`);
    } else if (it.kind === "finish") finished = await finishSession();
  }
  const head = logged.length ? `Logged ${logged[0].exercise}: ${logged.map(setLabel).join(", ")}.` : "";
  return { text: [head, ...notes].filter(Boolean).join(" ") || "Done.", logged, finished };
}

// ── Progress per body part ──────────────────────────────────────────────────

export type MuscleProgress = { muscle: string; thisWeek: number; avg4: number; target: { min: number; max: number; focus: boolean }; status: "under" | "on" | "over" };
export type LiftProgress = { exercise: string; key: string; best: number; change4w: number | null; lastDate: string; sessions: number; stalled: boolean; pr: boolean; lastSets: string };

export async function trainingProgress(weeks = 8): Promise<{ muscles: MuscleProgress[]; lifts: LiftProgress[]; sessions: number; guidance: string[] }> {
  const db = adminClient();
  const since = new Date(Date.now() - weeks * 7 * 86400_000).toISOString();
  const { data } = await db.from("training_sets").select("exercise, exercise_key, muscles, reps, weight_kg, seconds, created_at, session_id").gte("created_at", since).order("created_at");
  const sets: ProgressSet[] = (data ?? []).map((r) => ({ ...r, reps: num(r.reps), weight_kg: num(r.weight_kg), seconds: num(r.seconds) }));
  const now = Date.now();
  const weekOf = (iso: string) => Math.floor((now - new Date(iso).getTime()) / (7 * 86400_000)); // 0 = last 7 days
  const thisWeek = muscleSets(sets.filter((s) => weekOf(s.created_at) === 0));
  const last4 = muscleSets(sets.filter((s) => weekOf(s.created_at) < 4));
  const weeksLogged = Math.max(1, Math.min(4, Math.ceil((now - new Date(sets[0]?.created_at ?? now).getTime()) / (7 * 86400_000))));
  const muscles: MuscleProgress[] = (Object.keys(WEEKLY_SET_TARGETS) as (keyof typeof WEEKLY_SET_TARGETS)[]).map((m) => {
    const t = WEEKLY_SET_TARGETS[m];
    const w = Math.round((thisWeek[m] ?? 0) * 10) / 10;
    return { muscle: m, thisWeek: w, avg4: Math.round(((last4[m] ?? 0) / weeksLogged) * 10) / 10, target: t, status: w < t.min ? "under" : w > t.max ? "over" : "on" };
  });

  const byKey = new Map<string, ProgressSet[]>();
  for (const s of sets) byKey.set(s.exercise_key, [...(byKey.get(s.exercise_key) ?? []), s]);
  const lifts: LiftProgress[] = [];
  for (const [key, list] of byKey) {
    const sessions = [...new Set(list.map((s) => s.session_id))];
    const bestOf = (xs: ProgressSet[]) => Math.max(0, ...xs.map((x) => e1rm(x) ?? 0));
    const perSession = sessions.map((id) => bestOf(list.filter((s) => s.session_id === id)));
    const best = Math.max(0, ...perSession);
    const recent = list.filter((s) => weekOf(s.created_at) < 1);
    const old = list.filter((s) => weekOf(s.created_at) >= 4);
    const lastId = sessions.at(-1);
    lifts.push({
      exercise: list.at(-1)!.exercise,
      key,
      best,
      change4w: best && old.length ? Math.round((bestOf(list.filter((s) => weekOf(s.created_at) < 4)) - bestOf(old)) * 10) / 10 : null,
      lastDate: ymdIST(new Date(list.at(-1)!.created_at)),
      sessions: sessions.length,
      // Three sessions in a row without beating the best before them.
      stalled: perSession.length >= 4 && Math.max(...perSession.slice(-3)) <= Math.max(...perSession.slice(0, -3)),
      pr: !!best && bestOf(recent) === best && perSession.length > 1 && bestOf(list.filter((s) => weekOf(s.created_at) >= 1)) < best,
      lastSets: list.filter((s) => s.session_id === lastId).map(setLabel).join(", "),
    });
  }
  lifts.sort((a, b) => b.lastDate.localeCompare(a.lastDate));

  const guidance: string[] = [];
  const nSessions = new Set(sets.map((s) => s.session_id)).size;
  if (nSessions) {
    const under = muscles.filter((m) => m.target.focus && m.status === "under");
    if (under.length) guidance.push(`This week is light on ${under.map((m) => `${m.muscle} (${m.thisWeek}/${m.target.min} sets)`).join(", ")}: they're your focus areas, so fit them into the next sessions.`);
    const over = muscles.filter((m) => m.status === "over");
    if (over.length) guidance.push(`${over.map((m) => m.muscle).join(", ")} ${over.length > 1 ? "are" : "is"} above ${over.length > 1 ? "their" : "its"} weekly range: watch recovery${over.some((m) => m.muscle === "shoulders") ? " and the left shoulder" : ""}.`);
    for (const l of lifts.filter((x) => x.stalled).slice(0, 3)) guidance.push(`${l.exercise} has stalled for three sessions: drop the weight 10% and build back, or switch the rep range for 3 weeks.`);
    const prs = lifts.filter((x) => x.pr);
    if (prs.length) guidance.push(`New best this week: ${prs.map((p) => p.exercise).join(", ")}.`);
  }
  return { muscles, lifts, sessions: nSessions, guidance };
}

/** Compact recent history for Martha and the weekly review. */
export async function trainingDigest() {
  const db = adminClient();
  const [p, { data: sessions }] = await Promise.all([
    trainingProgress(8),
    db.from("training_sessions").select("started_at, title, summary").eq("status", "done").order("started_at", { ascending: false }).limit(8),
  ]);
  return {
    weekly_sets_by_muscle: Object.fromEntries(p.muscles.filter((m) => m.thisWeek || m.avg4).map((m) => [m.muscle, { this_week: m.thisWeek, avg_4wk: m.avg4, target: `${m.target.min}-${m.target.max}`, focus: m.target.focus }])),
    lifts: p.lifts.slice(0, 20).map((l) => ({ exercise: l.exercise, est_1rm_kg: l.best || null, change_4wk_kg: l.change4w, last: `${l.lastDate}: ${l.lastSets}`, stalled: l.stalled, pr_this_week: l.pr })),
    recent_sessions: (sessions ?? []).map((s) => ({ date: ymdIST(new Date(s.started_at)), title: s.title, ...(s.summary as object) })),
    guidance: p.guidance,
  };
}
