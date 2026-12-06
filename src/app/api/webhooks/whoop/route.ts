import { NextResponse } from "next/server";
import { after } from "next/server";
import { firstDelivery, hmacBase64, safeEqual } from "@/lib/connectors/store";
import { syncWhoop } from "@/lib/whoop/whoop";

export const maxDuration = 60;

/** Whoop v2 webhooks: X-WHOOP-Signature = base64(HMAC-SHA256(timestamp + body, client secret)). */
export async function POST(req: Request) {
  const raw = await req.text();
  const ts = req.headers.get("x-whoop-signature-timestamp") ?? "";
  const sig = req.headers.get("x-whoop-signature") ?? "";
  const secret = process.env.WHOOP_CLIENT_SECRET;
  if (!secret || !ts || !safeEqual(sig, hmacBase64(secret, ts + raw))) return NextResponse.json({ error: "bad signature" }, { status: 401 });
  if (Math.abs(Date.now() - Number(ts)) > 10 * 60_000) return NextResponse.json({ error: "stale" }, { status: 401 });
  const body = JSON.parse(raw) as { user_id: number; id: string; type: string; trace_id?: string };
  if (!(await firstDelivery("whoop", body.trace_id ?? `${body.type}:${body.id}:${ts}`))) return NextResponse.json({ ok: true });
  after(() => syncWhoop(2).then(() => undefined, () => undefined));
  return NextResponse.json({ ok: true });
}
