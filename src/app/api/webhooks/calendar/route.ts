import { NextResponse, after } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { adminClient } from "@/lib/supabase/admin";
import { runCalendarSync } from "@/lib/jobs/sync";

export const maxDuration = 300;

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Google Calendar push. Google sends no event data, only "this calendar changed": we check the
 * channel's secret token, answer at once, and pull that account's changes in the background.
 */
export async function POST(req: Request) {
  const channelId = req.headers.get("x-goog-channel-id");
  const token = req.headers.get("x-goog-channel-token");
  const state = req.headers.get("x-goog-resource-state");
  if (!channelId || !token) return new NextResponse(null, { status: 400 });

  const { data: cal } = await adminClient()
    .from("calendars")
    .select("account_id, watch_token")
    .eq("watch_channel_id", channelId)
    .maybeSingle();
  if (!cal?.watch_token || !same(token, cal.watch_token)) return new NextResponse(null, { status: 204 });
  // "sync" is Google's hello when a channel opens; nothing has changed yet.
  if (state !== "sync") after(() => runCalendarSync(cal.account_id).then(() => undefined));
  return new NextResponse(null, { status: 204 });
}
