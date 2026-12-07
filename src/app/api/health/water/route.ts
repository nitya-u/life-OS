import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";

/** POST { ml, source? }: logs water. Used by the notification buttons and the Health page. */
export async function POST(req: Request) {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { ml?: number; source?: string };
  const ml = Math.round(Number(body.ml ?? 250));
  if (!Number.isFinite(ml) || ml <= 0 || ml > 3000) return NextResponse.json({ error: "bad amount" }, { status: 400 });
  const { error } = await adminClient().from("water_log").insert({ ml, source: body.source === "push" ? "push" : "app" });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
