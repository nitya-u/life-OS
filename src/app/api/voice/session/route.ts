import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { signedSessionUrl, voiceConfigured } from "@/lib/voice/elevenlabs";

/** Signed URL for the in-app voice conversation with Martha (owner only). */
export async function GET() {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!voiceConfigured()) return NextResponse.json({ error: "Voice isn't set up yet" }, { status: 503 });
  try {
    return NextResponse.json({ signedUrl: await signedSessionUrl() });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
