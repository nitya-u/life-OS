import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { isCronAuthorized } from "@/lib/jobs/auth";
import { apnsConfigured, sendApns } from "@/lib/app/apns";

/** POST: a test notification to every paired Haven iPhone app (owner session, or the background-job secret). */
export async function POST(req: Request) {
  if (!isCronAuthorized(req) && !(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const r = await sendApns({ title: "Martha", body: "Test from Haven: notifications reach your iPhone app.", url: "/", tag: "hello" });
  return NextResponse.json({ configured: apnsConfigured(), sent: r.sent, failed: r.failed, error: r.error });
}
