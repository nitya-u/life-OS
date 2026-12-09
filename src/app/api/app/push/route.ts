import { NextResponse } from "next/server";
import { verifyDevice } from "@/lib/widget/devices";
import { adminClient } from "@/lib/supabase/admin";
import { apnsConfigured, sendApns } from "@/lib/app/apns";

/** POST { token, sandbox, test? }: this iPhone's Apple push token, so Martha's notifications reach the app. */
export async function POST(req: Request) {
  const device = await verifyDevice(req.headers.get("authorization"));
  if (!device) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { token, sandbox, test } = (await req.json().catch(() => ({}))) as { token?: string; sandbox?: boolean; test?: boolean };
  if (!token || !/^[0-9a-f]{64,200}$/i.test(token)) return NextResponse.json({ error: "bad token" }, { status: 400 });
  const { error } = await adminClient().from("widget_devices").update({ apns_token: token.toLowerCase(), apns_sandbox: !!sandbox }).eq("id", device);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (test) {
    const r = await sendApns({ title: "Martha", body: "Notifications are on in the Haven app.", url: "/", tag: "hello" });
    return NextResponse.json({ ok: true, configured: apnsConfigured(), sent: r.sent, error: r.error });
  }
  return NextResponse.json({ ok: true, configured: apnsConfigured() });
}
