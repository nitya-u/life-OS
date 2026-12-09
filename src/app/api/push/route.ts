import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { sendPush, vapidPublicKey } from "@/lib/health/push";

/** GET: the VAPID public key a device needs to subscribe. */
export async function GET() {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ publicKey: await vapidPublicKey() });
}

type Sub = { endpoint?: string; keys?: { p256dh?: string; auth?: string } };

/** POST { subscription, test? }: saves this device for Martha's notifications. */
export async function POST(req: Request) {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { subscription, test } = (await req.json()) as { subscription?: Sub; test?: boolean };
  const s = subscription;
  if (!s?.endpoint || !/^https:\/\//.test(s.endpoint) || !s.keys?.p256dh || !s.keys?.auth) return NextResponse.json({ error: "bad subscription" }, { status: 400 });
  const { error } = await adminClient()
    .from("push_subscriptions")
    .upsert({ endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth }, user_agent: req.headers.get("user-agent")?.slice(0, 300) ?? null, failures: 0 }, { onConflict: "endpoint" });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (test) {
    // Say so if the hello never left: otherwise the toggle reads "on" while nothing arrives.
    const r = await sendPush({ title: "Martha", body: "Notifications are on. I'll remind you about water through the day.", url: "/health", tag: "hello" });
    if (!r.sent) return NextResponse.json({ error: `The test notification didn't go through${r.error ? ` (${r.error})` : ""}. Turn it off and on again.` }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}

/** DELETE { endpoint }: this device stops getting notifications. */
export async function DELETE(req: Request) {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { endpoint } = (await req.json()) as { endpoint?: string };
  if (endpoint) await adminClient().from("push_subscriptions").delete().eq("endpoint", endpoint);
  return NextResponse.json({ ok: true });
}
