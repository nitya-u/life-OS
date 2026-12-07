import { NextResponse, after } from "next/server";
import { firstDelivery, getState, hmacHex, safeEqual, setState } from "@/lib/connectors/store";
import { runNotion } from "@/lib/notion/sync";

export const maxDuration = 60;

/**
 * Notion webhooks. On setup Notion POSTs {verification_token}; we keep it (it is also the
 * signing secret) and Nitya pastes it into Notion's "Verify" box (shown on Settings).
 * Afterwards X-Notion-Signature = "sha256=" + HMAC-SHA256(verification_token, body).
 */
export async function POST(req: Request) {
  const raw = await req.text();
  const body = JSON.parse(raw) as { verification_token?: string; id?: string; type?: string };
  const saved = await getState<{ token: string }>("notion.webhook");
  if (body.verification_token && !saved) {
    await setState("notion.webhook", { token: body.verification_token, at: new Date().toISOString() });
    return NextResponse.json({ ok: true });
  }
  if (!saved) return NextResponse.json({ error: "not verified" }, { status: 401 });
  const sig = req.headers.get("x-notion-signature") ?? "";
  if (!safeEqual(sig, `sha256=${hmacHex(saved.token, raw)}`)) return NextResponse.json({ error: "bad signature" }, { status: 401 });
  if (body.id && !(await firstDelivery("notion", body.id))) return NextResponse.json({ ok: true });
  after(() => runNotion(true).then(() => undefined, () => undefined));
  return NextResponse.json({ ok: true });
}
