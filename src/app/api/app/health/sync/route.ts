import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyDevice } from "@/lib/widget/devices";
import { adminClient } from "@/lib/supabase/admin";

/**
 * POST /api/app/health/sync (12 Dec): what the iPhone read from Apple Health.
 * Daily steps go on health_daily; a smart scale's weight and body fat go into body_metrics (source "apple", one row a day).
 */
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Body = z.object({
  steps: z.array(z.object({ day: Day, steps: z.number().int().min(0).max(200_000) })).max(31).default([]),
  weights: z.array(z.object({ day: Day, kg: z.number().min(20).max(300), fat: z.number().min(2).max(70).nullable() })).max(31).default([]),
});

export async function POST(req: Request) {
  if (!(await verifyDevice(req.headers.get("authorization")))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const db = adminClient();
  let steps = 0;
  for (const s of b.data.steps) {
    // Only the steps column: Whoop owns the rest of the row.
    const { data } = await db.from("health_daily").update({ steps: s.steps, updated_at: new Date().toISOString() }).eq("day", s.day).select("day");
    if (!data?.length) await db.from("health_daily").insert({ day: s.day, steps: s.steps, source: "apple" });
    steps++;
  }
  let weights = 0;
  for (const w of b.data.weights) {
    await db.from("body_metrics").delete().eq("source", "apple").eq("measured_on", w.day);
    const { error } = await db.from("body_metrics").insert({ measured_on: w.day, weight_kg: Math.round(w.kg * 10) / 10, body_fat_pct: w.fat == null ? null : Math.round(w.fat * 10) / 10, source: "apple" });
    if (!error) weights++;
  }
  return NextResponse.json({ ok: true, steps, weights });
}
