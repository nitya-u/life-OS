import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { isCronAuthorized } from "@/lib/jobs/auth";
import { callNitya } from "@/lib/voice/elevenlabs";
import { ringViaOpenai, openaiVoiceDefault } from "@/lib/voice/openai";
import { getState, safeEqual, setState } from "@/lib/connectors/store";

/** A personal key for one-tap shortcuts (iPhone Shortcuts "Get Contents of URL"). It can only ring Nitya's own phone. */
function shortcutAuthorized(req: Request) {
  const key = process.env.CALL_ME_SECRET;
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return !!key && !!got && safeEqual(got, key);
}

/** Martha calls Nitya's phone. Owner tap in the app, a home-screen shortcut, or the scheduler (morning brief call). */
export async function POST(req: Request) {
  if (!shortcutAuthorized(req) && !isCronAuthorized(req) && !(await currentOwner())) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  // A double tap shouldn't ring twice.
  const last = await getState<{ at: number }>("voice.lastCall");
  if (last && Date.now() - last.at < 45_000) return NextResponse.json({ ok: true, note: "Already calling you" });
  await setState("voice.lastCall", { at: Date.now() });
  const { firstMessage, provider } = (await req.json().catch(() => ({}))) as { firstMessage?: string; provider?: "openai" | "elevenlabs" };
  // OpenAI speech-to-speech when VOICE_PROVIDER=openai, or when the call asks for it (side-by-side trial).
  const openai = provider ? provider === "openai" : openaiVoiceDefault();
  try {
    if (openai) {
      if (!process.env.NITYA_PHONE) throw new Error("Calling isn't set up yet (NITYA_PHONE missing)");
      return NextResponse.json({ ok: true, provider: "openai", ...(await ringViaOpenai(process.env.NITYA_PHONE, firstMessage)) });
    }
    return NextResponse.json({ ok: true, ...(await callNitya(firstMessage)) });
  } catch (e) {
    await setState("voice.lastCall", { at: 0 });
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
