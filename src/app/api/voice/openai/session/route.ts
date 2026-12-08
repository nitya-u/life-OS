import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { realtimeConfigured, startWebrtc } from "@/lib/voice/openai";

/** In-app call with Martha on OpenAI: the browser sends its SDP offer, gets OpenAI's answer back (owner only). */
export async function POST(req: Request) {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!realtimeConfigured()) return NextResponse.json({ error: "The new voice isn't set up yet (OPENAI_API_KEY missing)" }, { status: 503 });
  try {
    const answer = await startWebrtc(await req.text());
    return new NextResponse(answer, { headers: { "Content-Type": "application/sdp" } });
  } catch (e) {
    console.error("openai voice session failed", e);
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
