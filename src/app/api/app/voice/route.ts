import { NextResponse } from "next/server";
import { verifyDevice } from "@/lib/widget/devices";
import { realtimeConfigured, startWebrtc } from "@/lib/voice/openai";

/**
 * Native call with Martha (12 Dec): the iPhone app's WebRTC offer in, OpenAI's SDP answer out.
 * Same session (voice, tools, greeting) as the web call; the OpenAI key stays on the server.
 */
export async function POST(req: Request) {
  if (!(await verifyDevice(req.headers.get("authorization")))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!realtimeConfigured()) return NextResponse.json({ error: "Calls aren't set up yet" }, { status: 503 });
  try {
    const answer = await startWebrtc(await req.text());
    return new NextResponse(answer, { headers: { "Content-Type": "application/sdp" } });
  } catch (e) {
    console.error("app voice session failed", e);
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
