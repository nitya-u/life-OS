/**
 * Exercise catalogue and progression maths for training mode. Pure (no server imports) so the
 * gym screen and the tests can use it too.
 */

export const MUSCLES = [
  "chest",
  "back",
  "shoulders",
  "traps",
  "biceps",
  "triceps",
  "forearms",
  "abs",
  "quads",
  "hamstrings",
  "glutes",
  "calves",
  "lower back",
  "adductors",
] as const;
export type Muscle = (typeof MUSCLES)[number];

export type Exercise = { key: string; name: string; aliases: string[]; primary: Muscle[]; secondary?: Muscle[]; timed?: boolean; warmup?: boolean };

const E = (key: string, name: string, aliases: string[], primary: Muscle[], secondary: Muscle[] = [], extra: Partial<Exercise> = {}): Exercise => ({ key, name, aliases, primary, secondary, ...extra });

/** Covers his plan (11 Dec) and the usual gym lifts. Unknown ones still log; Martha names their muscles. */
export const EXERCISES: Exercise[] = [
  E("band-warmup", "Band shoulder warm-up", ["band shoulder warm", "band warm", "pull apart", "external rotation", "warm up", "warmup"], ["shoulders"], [], { warmup: true }),
  E("incline-db-press", "Incline DB press", ["incline db press", "incline dumbbell press", "incline press", "incline bench"], ["chest"], ["shoulders", "triceps"]),
  E("db-bench-press", "DB bench press", ["db bench", "dumbbell bench", "flat db press", "dumbbell press"], ["chest"], ["shoulders", "triceps"]),
  E("bench-press", "Bench press", ["bench press", "barbell bench", "flat bench"], ["chest"], ["shoulders", "triceps"]),
  E("machine-chest-press", "Machine chest press", ["machine chest press", "chest press", "machine press"], ["chest"], ["shoulders", "triceps"]),
  E("cable-fly", "Cable fly", ["cable fly", "cable flye", "cable crossover", "crossover", "fly", "flye"], ["chest"]),
  E("pec-deck", "Pec deck", ["pec deck", "pec fly", "butterfly"], ["chest"]),
  E("push-up", "Push-up", ["push up", "pushup", "push-up"], ["chest"], ["triceps", "shoulders"]),
  E("shoulder-press", "Shoulder press", ["shoulder press", "overhead press", "military press", "ohp", "db press seated", "seated db shoulder", "arnold press"], ["shoulders"], ["triceps"]),
  E("lateral-raise", "Lateral raise", ["lateral raise", "side raise", "lateral", "laterals", "side lateral"], ["shoulders"]),
  E("rear-delt-fly", "Rear-delt fly", ["rear delt", "reverse fly", "reverse pec deck", "rear fly"], ["shoulders"], ["traps"]),
  E("face-pull", "Face pull", ["face pull", "facepull"], ["shoulders"], ["traps"]),
  E("upright-row", "Upright row", ["upright row"], ["shoulders"], ["traps"]),
  E("shrug", "Shrugs", ["shrug"], ["traps"], ["forearms"]),
  E("lat-pulldown", "Lat pulldown", ["lat pulldown", "pulldown", "pull down", "lat pull"], ["back"], ["biceps"]),
  E("pull-up", "Pull-up", ["pull up", "pullup", "chin up", "chinup"], ["back"], ["biceps"]),
  E("chest-supported-row", "Chest-supported row", ["chest supported row", "chest-supported row", "t bar row", "tbar row", "machine row"], ["back"], ["biceps", "shoulders"]),
  E("seated-cable-row", "Seated cable row", ["seated cable row", "cable row", "seated row"], ["back"], ["biceps"]),
  E("db-row", "DB row", ["db row", "dumbbell row", "one arm row", "single arm row"], ["back"], ["biceps"]),
  E("barbell-row", "Barbell row", ["barbell row", "bent over row", "bent-over row"], ["back"], ["biceps", "lower back"]),
  E("hammer-curl", "Hammer curl", ["hammer curl", "hammer"], ["biceps"], ["forearms"]),
  E("incline-curl", "Incline DB curl", ["incline curl", "incline db curl", "incline dumbbell curl"], ["biceps"]),
  E("preacher-curl", "Preacher curl", ["preacher"], ["biceps"]),
  E("ez-curl", "EZ curl", ["ez curl", "ez bar curl", "barbell curl"], ["biceps"]),
  E("cable-curl", "Cable curl", ["cable curl"], ["biceps"]),
  E("db-curl", "DB curl", ["db curl", "dumbbell curl", "bicep curl", "biceps curl", "curl"], ["biceps"]),
  E("rope-pushdown", "Rope pushdown", ["rope pushdown", "rope push down", "pushdown", "push down", "tricep pushdown", "band pushdown"], ["triceps"]),
  E("overhead-extension", "Overhead triceps extension", ["overhead extension", "overhead tricep", "overhead triceps", "overhead cable extension", "french press"], ["triceps"]),
  E("skull-crusher", "Skull crusher", ["skull crusher", "skullcrusher", "lying extension"], ["triceps"]),
  E("dips", "Dips", ["bench dip", "chair dip", "dips", "dip"], ["triceps"], ["chest", "shoulders"]),
  E("reverse-wrist-curl", "Reverse wrist curl", ["reverse wrist curl"], ["forearms"]),
  E("wrist-curl", "Wrist curl", ["wrist curl"], ["forearms"]),
  E("wrist-roller", "Wrist roller", ["wrist roller"], ["forearms"]),
  E("farmer-carry", "Farmer carry", ["farmer", "farmers walk", "farmer walk"], ["forearms"], ["traps", "abs"]),
  E("dead-hang", "Dead hang", ["dead hang", "hang"], ["forearms"], ["back"], { timed: true }),
  E("leg-press", "Leg press", ["leg press"], ["quads"], ["glutes"]),
  E("hack-squat", "Hack squat", ["hack squat"], ["quads"], ["glutes"]),
  E("bulgarian-split-squat", "Bulgarian split squat", ["bulgarian", "split squat", "bss"], ["quads", "glutes"]),
  E("lunge", "Lunges", ["lunge"], ["quads", "glutes"]),
  E("leg-extension", "Leg extension", ["leg extension"], ["quads"]),
  E("leg-curl", "Leg curl", ["leg curl", "hamstring curl"], ["hamstrings"]),
  E("rdl", "Romanian deadlift", ["romanian", "rdl", "stiff leg"], ["hamstrings"], ["glutes", "lower back"]),
  E("hip-thrust", "Hip thrust", ["hip thrust", "glute bridge"], ["glutes"], ["hamstrings"]),
  E("back-extension", "Back extension", ["back extension", "hyperextension", "hyper extension"], ["lower back"], ["glutes", "hamstrings"]),
  E("bird-dog", "Bird dog", ["bird dog"], ["lower back"], ["abs"]),
  E("adductor", "Adductor machine", ["adductor", "hip adduction"], ["adductors"]),
  E("copenhagen", "Copenhagen side plank", ["copenhagen"], ["adductors"], ["abs"], { timed: true }),
  E("calf-raise", "Calf raise", ["calf"], ["calves"]),
  E("hanging-knee-raise", "Hanging knee raise", ["hanging knee", "knee raise", "hanging leg raise"], ["abs"]),
  E("leg-raise", "Leg raise", ["leg raise", "lying leg raise"], ["abs"]),
  E("cable-crunch", "Cable crunch", ["cable crunch"], ["abs"]),
  E("bicycle-crunch", "Bicycle crunch", ["bicycle"], ["abs"]),
  E("ab-wheel", "Ab wheel", ["ab wheel", "ab roller", "rollout"], ["abs"]),
  E("dead-bug", "Dead bug", ["dead bug", "deadbug"], ["abs"], ["lower back"]),
  E("side-plank", "Side plank", ["side plank"], ["abs"], [], { timed: true }),
  E("plank", "Plank", ["plank"], ["abs"], [], { timed: true }),
  E("crunch", "Crunch", ["crunch", "sit up", "situp"], ["abs"]),
];

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
const ALIASES = EXERCISES.flatMap((e) => [e.name, ...e.aliases].map((a) => ({ a: norm(a), e }))).sort((x, y) => y.a.length - x.a.length);

/** Best catalogue match for what he typed or said ("incline dumbbell press" → Incline DB press). */
export function matchExercise(text: string): Exercise | null {
  const t = norm(text);
  if (t.trim().length < 2) return null;
  // Plurals too: "wrist curls", "lunges", "dips".
  return ALIASES.find((x) => t.includes(x.a) || t.includes(`${x.a.trimEnd()}s `) || t.includes(`${x.a.trimEnd()}es `))?.e ?? null;
}

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "exercise";
const title = (s: string) => s.trim().replace(/^\w/, (c) => c.toUpperCase());

/** Exercise identity for a name: the catalogue entry, or a new one with the muscles Martha gave. */
export function resolveExercise(name: string, muscles: string[] = []): { key: string; name: string; muscles: Muscle[]; secondary: Muscle[]; timed: boolean; warmup: boolean } {
  const m = matchExercise(name);
  if (m) return { key: m.key, name: m.name, muscles: m.primary, secondary: m.secondary ?? [], timed: !!m.timed, warmup: !!m.warmup };
  const ok = muscles.filter((x): x is Muscle => (MUSCLES as readonly string[]).includes(x));
  return { key: slug(name), name: title(name), muscles: ok, secondary: [], timed: false, warmup: false };
}

export function secondaryOf(key: string): Muscle[] {
  return EXERCISES.find((e) => e.key === key)?.secondary ?? [];
}

// ── Plan parsing ────────────────────────────────────────────────────────────

export type PlannedExercise = { name: string; key: string; sets: number; reps: string };

const DAY_NAMES: Record<string, string[]> = {
  mon: ["mon", "monday"],
  tue: ["tue", "tues", "tuesday"],
  wed: ["wed", "wednesday"],
  thu: ["thu", "thur", "thurs", "thursday"],
  fri: ["fri", "friday"],
  sat: ["sat", "saturday"],
  sun: ["sun", "sunday"],
};

/**
 * Pulls the day's exercises out of the workout plan's markdown, e.g. under "**Tue – Back + biceps**":
 * "- Lat pulldown 3x8-10" and "- Hanging knee raise 3x12, cable crunch 3x12, plank 3x40s".
 */
export function planForDay(markdown: string, dow: string): { title: string | null; exercises: PlannedExercise[] } {
  const lines = markdown.split("\n");
  const names = DAY_NAMES[dow] ?? [dow];
  const isHeading = (l: string) => /^\s*(#{1,6}\s|\*\*[^*]+\*\*\s*$)/.test(l);
  const start = lines.findIndex((l) => isHeading(l) && names.some((n) => new RegExp(`\\b${n}\\b`, "i").test(l)));
  if (start < 0) return { title: null, exercises: [] };
  const titleLine = lines[start].replace(/[#*]/g, "").trim();
  const heading = titleLine.split(/\s[–—-]\s/).slice(1).join(" – ").trim() || titleLine;
  const out: PlannedExercise[] = [];
  for (const l of lines.slice(start + 1)) {
    if (isHeading(l)) break;
    const item = l.match(/^\s*[-*]\s+(.*)$/)?.[1];
    if (!item) continue;
    for (const raw of item.replace(/\([^)]*\)/g, "").split(/,|\+(?=\s*[a-z])/i)) {
      const piece = raw.trim();
      const m = piece.match(/^(.*?)\s+(\d+)\s*[x×]\s*([\d-]+\s*(?:s|sec|m)?)(?:\s*(?:\/\s*\w+|each|per side))?/i);
      const name = (m ? m[1] : piece).replace(/\s+(or)\s+.*$/i, "").trim();
      if (!name || name.length > 60) continue;
      const r = resolveExercise(name);
      out.push({ name: r.name === title(name) ? title(name) : r.name, key: r.key, sets: m ? Number(m[2]) : 3, reps: m ? m[3].replace(/\s+/g, "") : "" });
    }
  }
  return { title: heading, exercises: out };
}

// ── Progression ─────────────────────────────────────────────────────────────

export type LoggedSet = { reps: number | null; weight_kg: number | null; seconds: number | null };

/** Estimated one-rep max (Epley). Only meaningful for 1-15 reps with a load. */
export function e1rm(s: LoggedSet): number | null {
  if (!s.weight_kg || !s.reps || s.reps > 15) return null;
  return Math.round(s.weight_kg * (1 + s.reps / 30) * 10) / 10;
}

const fmtKg = (n: number) => (Number.isInteger(n) ? `${n}` : n.toFixed(1).replace(/\.0$/, ""));
export const setLabel = (s: LoggedSet) => (s.seconds ? `${s.seconds}s` : s.weight_kg ? `${fmtKg(Number(s.weight_kg))}×${s.reps ?? "?"}` : `${s.reps ?? "?"} reps`);

/**
 * Double progression: stay at a weight until every working set reaches the top of the rep range,
 * then go up one step (2.5 kg on bars and machines, 1 kg on light dumbbells).
 */
export function nextTarget(last: LoggedSet[], reps: string): { text: string; weight_kg: number | null; reps: number | null } | null {
  const work = last.filter((s) => s.weight_kg && s.reps);
  if (!work.length) {
    const timed = last.filter((s) => s.seconds);
    if (timed.length) {
      const best = Math.max(...timed.map((s) => s.seconds!));
      return { text: `Last time ${best}s. Try ${best + 5}s.`, weight_kg: null, reps: null };
    }
    const bw = last.filter((s) => s.reps);
    if (bw.length) {
      const best = Math.max(...bw.map((s) => s.reps!));
      return { text: `Last time ${best} reps. Beat it by one.`, weight_kg: null, reps: best + 1 };
    }
    return null;
  }
  const top = Number(reps.split("-").pop()?.replace(/\D/g, "")) || null;
  const weight = Math.max(...work.map((s) => Number(s.weight_kg)));
  const atWeight = work.filter((s) => Number(s.weight_kg) === weight);
  const minReps = Math.min(...atWeight.map((s) => s.reps!));
  const step = weight < 15 ? 1 : 2.5;
  if (top && minReps >= top) return { text: `You hit ${top}+ on every set. Go up to ${fmtKg(weight + step)} kg.`, weight_kg: weight + step, reps: Number(reps.split("-")[0]) || top };
  if (top) return { text: `Stay at ${fmtKg(weight)} kg and get every set to ${top}.`, weight_kg: weight, reps: top };
  return { text: `Last time ${fmtKg(weight)} kg. Match it, then add a rep.`, weight_kg: weight, reps: minReps };
}

/** Weekly hard-set targets per muscle, set from his goal (11 Dec): grow abs, shoulders and arms; maintain the rest. */
export const WEEKLY_SET_TARGETS: Record<Muscle, { min: number; max: number; focus: boolean }> = {
  abs: { min: 12, max: 20, focus: true },
  shoulders: { min: 12, max: 20, focus: true },
  biceps: { min: 10, max: 18, focus: true },
  triceps: { min: 10, max: 18, focus: true },
  forearms: { min: 8, max: 16, focus: true },
  chest: { min: 6, max: 12, focus: false },
  back: { min: 8, max: 14, focus: false },
  quads: { min: 6, max: 12, focus: false },
  hamstrings: { min: 4, max: 10, focus: false },
  glutes: { min: 4, max: 10, focus: false },
  traps: { min: 4, max: 10, focus: false },
  "lower back": { min: 2, max: 8, focus: false },
  adductors: { min: 2, max: 8, focus: false },
  calves: { min: 0, max: 8, focus: false },
};

export type ProgressSet = LoggedSet & { exercise: string; exercise_key: string; muscles: string[]; created_at: string; session_id: string | null };

/** Sets count fully for primary muscles and half for secondary ones; warm-ups don't count. */
export function muscleSets(sets: ProgressSet[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of sets) {
    if (EXERCISES.find((e) => e.key === s.exercise_key)?.warmup) continue;
    for (const m of s.muscles) out[m] = (out[m] ?? 0) + 1;
    for (const m of secondaryOf(s.exercise_key)) out[m] = (out[m] ?? 0) + 0.5;
  }
  return out;
}
