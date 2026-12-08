import { NextResponse } from "next/server";
import { acceptCall, readTicket, rejectCall, verifyOpenaiWebhook } from "@/lib/voice/openai";
import { firstDelivery } from "@/lib/connectors/store";

/**
 * OpenAI asks here whether to take a phone call that reached this project's SIP address.
 * Only calls Haven placed itself (Twilio adds a signed X-Haven-Ticket header) are accepted.
 */
type Incoming = { id: string; type: string; data?: { call_id?: string; sip_headers?: { name: string; value: string }[] } };

export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifyOpenaiWebhook(raw, req.headers, process.env.OPENAI_WEBHOOK_SECRET)) return NextResponse.json({ error: "bad signature" }, { status: 401 });
  const event = JSON.parse(raw) as Incoming;
  if (event.type !== "realtime.call.incoming" || !event.data?.call_id) return NextResponse.json({ ok: true });
  if (!(await firstDelivery("openai", req.headers.get("webhook-id") ?? event.id))) return NextResponse.json({ ok: true });
  const callId = event.data.call_id;
  const header = event.data.sip_headers?.find((h) => h.name.toLowerCase() === "x-haven-ticket")?.value;
  const ticket = readTicket(header ? decodeURIComponent(header) : null);
  if (!ticket) {
    console.warn("openai voice: rejected call without a valid Haven ticket");
    await rejectCall(callId);
    return NextResponse.json({ ok: true });
  }
  try {
    await acceptCall(callId, ticket.greeting || undefined);
  } catch (e) {
    console.error("openai voice accept failed", e);
    return NextResponse.json({ error: "accept failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
