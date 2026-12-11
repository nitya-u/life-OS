import { NextResponse } from "next/server";
import { verifyDevice } from "@/lib/widget/devices";
import { adminClient } from "@/lib/supabase/admin";
import { ymdIST } from "@/lib/life/format";

/** POST { ml }: the "Drank a glass" button on a water notification in the iPhone app. */
export async function POST(req: Request) {
  const device = await verifyDevice(req.headers.get("authorization"));
  if (!device) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { ml } = (await req.json().catch(() => ({}))) as { ml?: number };
  const v = Math.round(Number(ml));
  if (!(v > 0 && v <= 3000)) return NextResponse.json({ error: "bad amount" }, { status: 400 });
  const db = adminClient();
  const { error } = await db.from("water_log").insert({ ml: v, source: "app" });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const { data } = await db.from("water_log").select("ml").gte("drank_at", new Date(`${ymdIST()}T00:00:00+05:30`).toISOString());
  return NextResponse.json({ ok: true, today_ml: (data ?? []).reduce((a, b) => a + b.ml, 0) });
}
