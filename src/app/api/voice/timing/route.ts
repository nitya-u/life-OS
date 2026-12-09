import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";

/**
 * Where a voice turn's time went, as the browser saw it: milliseconds from the moment Nitya stopped
 * talking to each step (tool call started, tool finished, first sound). Logged only, to find slow steps.
 */
export async function POST(req: Request) {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { turn?: number; marks?: Record<string, number>; tools?: string[] } | null;
  if (!body?.marks || typeof body.marks !== "object") return NextResponse.json({ error: "bad timing" }, { status: 400 });
  const marks = Object.fromEntries(
    Object.entries(body.marks)
      .filter(([k, v]) => /^[a-z0-9_.]{1,80}$/i.test(k) && Number.isFinite(v))
      .slice(0, 60),
  );
  console.log("voice-timing", JSON.stringify({ turn: Number(body.turn) || 0, tools: (body.tools ?? []).slice(0, 10).map((t) => String(t).slice(0, 60)), marks }));
  return NextResponse.json({ ok: true });
}
