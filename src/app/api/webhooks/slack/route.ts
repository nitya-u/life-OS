import { NextResponse, after } from "next/server";
import { firstDelivery, hmacHex, safeEqual } from "@/lib/connectors/store";
import { captureSlackMessage, type SlackMessageEvent } from "@/lib/slack/slack";
import { handleMarthaDm } from "@/lib/slack/chat";

// Martha answering a Slack DM can take a while with tools.
export const maxDuration = 300;

/** Slack Events API. Signature: v0=HMAC-SHA256(signing secret, "v0:{ts}:{body}"). Must answer within 3s. */
export async function POST(req: Request) {
  const raw = await req.text();
  const ts = req.headers.get("x-slack-request-timestamp") ?? "";
  const sig = req.headers.get("x-slack-signature") ?? "";
  const secret = process.env.SLACK_SIGNING_SECRET;
  if (!secret || !ts || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return NextResponse.json({ error: "bad request" }, { status: 401 });
  if (!safeEqual(sig, `v0=${hmacHex(secret, `v0:${ts}:${raw}`)}`)) return NextResponse.json({ error: "bad signature" }, { status: 401 });

  const body = JSON.parse(raw) as { type: string; challenge?: string; event_id?: string; team_id?: string; event?: SlackMessageEvent };
  if (body.type === "url_verification") return NextResponse.json({ challenge: body.challenge });
  if (body.type !== "event_callback" || !body.event || !body.team_id) return NextResponse.json({ ok: true });
  if (!(await firstDelivery("slack", body.event_id ?? `${body.event.channel}:${body.event.ts}`))) return NextResponse.json({ ok: true });
  if (body.event.type === "message") {
    const team = body.team_id;
    const ev = body.event;
    // Nitya's DM with Martha is a chat with her; everything else is captured like mail.
    after(async () => {
      try {
        if (ev.channel_type === "im" && (await handleMarthaDm(team, ev)) === "handled") return;
        await captureSlackMessage(team, ev);
      } catch (e) {
        console.error("slack event failed", String((e as Error).message ?? e));
      }
    });
  }
  return NextResponse.json({ ok: true });
}
