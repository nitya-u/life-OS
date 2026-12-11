"use server";
import { revalidatePath } from "next/cache";
import { currentOwner } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import * as T from "@/lib/health/training";

async function owner() {
  if (!(await currentOwner())) throw new Error("Not signed in");
}

type Out = { state: T.TrainingState; reply?: string; finished?: T.Summary | null; error?: string };

async function run(fn: () => Promise<{ reply?: string; finished?: T.Summary | null } | void>): Promise<Out> {
  await owner();
  try {
    const r = (await fn()) ?? {};
    revalidatePath("/health");
    return { state: await T.trainingState(), ...r };
  } catch (e) {
    return { state: await T.trainingState(), error: String((e as Error).message ?? e) };
  }
}

export const refresh = async () => run(async () => {});
export const startWorkout = async () => run(async () => void (await T.startSession()));
export const pickExercise = async (name: string) => run(() => T.switchExercise(name));
export const beginSet = async () => run(() => T.beginSet());
export const endSet = async () => run(() => T.endSet());
export const logSet = async (s: { reps: number | null; weight_kg: number | null; seconds: number | null }) =>
  run(async () => {
    const [set] = await T.logSets([{ ...s, exercise: null }]);
    return { reply: set ? `Logged ${set.exercise} ${set.seconds ? `${set.seconds}s` : `${set.weight_kg ?? 0} kg × ${set.reps ?? "?"}`}.` : undefined };
  });
export const sayLog = async (text: string) =>
  run(async () => {
    const r = await T.logFromText(text);
    return { reply: r.text, finished: r.finished };
  });
export const editSet = async (id: string, patch: { reps: number | null; weight_kg: number | null; seconds: number | null }) => run(() => T.updateSet(id, patch));
export const removeSet = async (id: string) => run(() => T.deleteSet(id));
export const finishWorkout = async () => run(async () => ({ finished: await T.finishSession() }));
export const drink = async (ml: number) =>
  run(async () => {
    await adminClient().from("water_log").insert({ ml: Math.min(3000, Math.max(1, Math.round(ml))), source: "app" });
  });
