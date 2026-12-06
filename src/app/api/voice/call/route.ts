import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { isCronAuthorized } from "@/lib/jobs/auth";
import { callNitya } from "@/lib/voice/elevenlabs";

/** Martha calls Nitya's phone. Owner tap in the app, or the scheduler (morning brief call). */
export async function POST(req: Request) {
  if (!(await currentOwner()) && !isCronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { firstMessage } = (await req.json().catch(() => ({}))) as { firstMessage?: string };
  try {
    return NextResponse.json(await callNitya(firstMessage));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
