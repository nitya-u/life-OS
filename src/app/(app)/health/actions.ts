"use server";
import { revalidatePath } from "next/cache";
import { currentOwner } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { ymdIST, weekStartIST, addDays } from "@/lib/life/format";
import { estimateMeal } from "@/lib/health/meal-photo";
import { writeHealthReview } from "@/lib/health/review";
import { indexItem } from "@/lib/search-index";

async function owner() {
  if (!(await currentOwner())) throw new Error("Not signed in");
  return adminClient();
}
const str = (f: FormData, k: string) => {
  const v = String(f.get(k) ?? "").trim();
  return v || null;
};
const num = (f: FormData, k: string) => {
  const raw = String(f.get(k) ?? "").trim().replace(",", ".");
  const v = Number(raw);
  return raw !== "" && Number.isFinite(v) ? v : null;
};
const photoOf = (f: FormData, k: string) => {
  const file = f.get(k);
  return file instanceof File && file.size > 0 ? file : null;
};
const done = () => {
  revalidatePath("/health");
  revalidatePath("/");
};

export async function addWater(ml: number) {
  const db = await owner();
  const v = Math.round(ml);
  if (!(v > 0 && v <= 3000)) return;
  await db.from("water_log").insert({ ml: v, source: "app" });
  done();
}

export async function undoWater() {
  const db = await owner();
  const { data } = await db.from("water_log").select("id").gte("drank_at", new Date(`${ymdIST()}T00:00:00+05:30`).toISOString()).order("drank_at", { ascending: false }).limit(1).maybeSingle();
  if (data) await db.from("water_log").delete().eq("id", data.id);
  done();
}

/**
 * Logs a meal from a photo and/or words. Martha estimates calories and macros unless
 * Nitya typed them; the photo goes to the private meal-photos bucket.
 */
export async function logMeal(form: FormData): Promise<{ ok: boolean; message: string }> {
  const db = await owner();
  const note = str(form, "description");
  const photo = photoOf(form, "photo");
  if (!note && !photo) return { ok: false, message: "Add a photo or a few words." };
  let path: string | null = null;
  let b64: string | null = null;
  if (photo) {
    if (photo.size > 8 * 1024 * 1024) return { ok: false, message: "That photo is too large." };
    const bytes = Buffer.from(await photo.arrayBuffer());
    b64 = bytes.toString("base64");
    path = `${ymdIST()}/${crypto.randomUUID()}.jpg`;
    const { error } = await db.storage.from("meal-photos").upload(path, bytes, { contentType: photo.type || "image/jpeg" });
    if (error) path = null;
  }
  const typedKcal = num(form, "calories");
  const typedProtein = num(form, "protein_g");
  let est: Awaited<ReturnType<typeof estimateMeal>> | null = null;
  if (typedKcal == null || photo) {
    try {
      est = await estimateMeal({ photo: b64 ? { base64: b64, mediaType: photo?.type || "image/jpeg" } : undefined, note });
    } catch {
      est = null;
    }
  }
  const row = {
    description: note && est ? (photo ? `${note} (${est.description})` : note) : (note ?? est?.description ?? "Meal"),
    est_calories: typedKcal != null ? Math.round(typedKcal) : est ? Math.round(est.est_calories) : null,
    protein_g: typedProtein ?? est?.protein_g ?? null,
    carbs_g: est?.carbs_g ?? null,
    fat_g: est?.fat_g ?? null,
    photo_path: path,
    source: photo ? "photo" : "manual",
    notes: est ? `Martha's estimate (${est.confidence} confidence)` : null,
  };
  const { data, error } = await db.from("meals").insert(row).select("id, eaten_at").single();
  if (error) return { ok: false, message: error.message };
  await indexItem({ source: "meals", sourceId: data.id, text: `Meal: ${row.description}`, occurredAt: data.eaten_at }).catch(() => null);
  done();
  return { ok: true, message: row.est_calories ? `Logged: about ${row.est_calories} kcal, ${Math.round(row.protein_g ?? 0)} g protein.` : "Logged." };
}

export async function deleteMeal(form: FormData) {
  const db = await owner();
  const id = str(form, "id");
  if (id) await db.from("meals").delete().eq("id", id);
  done();
}

export async function logBody(form: FormData) {
  const db = await owner();
  const row = { measured_on: str(form, "date") ?? ymdIST(), weight_kg: num(form, "weight_kg"), body_fat_pct: num(form, "body_fat_pct"), waist_cm: num(form, "waist_cm"), source: "manual" };
  if (row.weight_kg == null && row.body_fat_pct == null && row.waist_cm == null) return;
  await db.from("body_metrics").insert(row);
  done();
}

export async function addProgressPhoto(form: FormData): Promise<{ ok: boolean; message: string }> {
  const db = await owner();
  const photo = photoOf(form, "photo");
  if (!photo) return { ok: false, message: "Choose a photo." };
  if (photo.size > 8 * 1024 * 1024) return { ok: false, message: "That photo is too large." };
  const pose = ["front", "side", "back"].includes(String(form.get("pose"))) ? String(form.get("pose")) : "front";
  const today = ymdIST();
  const given = str(form, "date");
  // The day the photo was taken (Nitya, 11 Dec: older photos get uploaded later). Never in the future.
  const day = given && /^\d{4}-\d{2}-\d{2}$/.test(given) && given <= today ? given : today;
  const path = `${day}/${pose}-${crypto.randomUUID()}.jpg`;
  const { error } = await db.storage.from("progress-photos").upload(path, Buffer.from(await photo.arrayBuffer()), { contentType: photo.type || "image/jpeg" });
  if (error) return { ok: false, message: error.message };
  const { data: w } = await db.from("body_metrics").select("weight_kg").not("weight_kg", "is", null).lte("measured_on", day).gte("measured_on", addDays(day, -7)).order("measured_on", { ascending: false }).limit(1).maybeSingle();
  await db.from("progress_photos").insert({ taken_on: day, pose, path, weight_kg: w?.weight_kg ?? null });
  done();
  return { ok: true, message: "Saved." };
}

export async function deleteProgressPhoto(form: FormData) {
  const db = await owner();
  const id = str(form, "id");
  if (!id) return;
  const { data } = await db.from("progress_photos").select("path").eq("id", id).maybeSingle();
  if (data) await db.storage.from("progress-photos").remove([data.path]);
  await db.from("progress_photos").delete().eq("id", id);
  done();
}

/** Reviews the current week (or last week early on Monday) on demand. */
export async function reviewWeekNow() {
  await owner();
  const now = ymdIST();
  const ws = weekStartIST();
  await writeHealthReview(now === ws ? addDays(ws, -7) : ws);
  done();
}

export async function toggleWaterReminders(form: FormData) {
  const db = await owner();
  await db.from("fitness_profile").upsert({ id: 1, water_reminders: form.get("on") === "1", updated_at: new Date().toISOString() });
  done();
}
