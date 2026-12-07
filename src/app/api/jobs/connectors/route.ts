import { after, NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/jobs/auth";
import { runConnectors } from "@/lib/jobs/connectors";

export const maxDuration = 300;

// Called every 10 minutes by Supabase pg_cron (see *_connectors_scheduler.sql).
// Answers at once and keeps working after the response: a first ClickUp import can take minutes,
// far past pg_net's 55 s timeout, and a request held open that long fails at the HTTP/2 layer.
export async function POST(req: Request) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const wait = new URL(req.url).searchParams.get("wait") === "1";
  if (wait) return NextResponse.json(await runConnectors());
  after(() => runConnectors().catch((e) => console.error("connectors", e)));
  return NextResponse.json({ started: true }, { status: 202 });
}
export const GET = POST;
