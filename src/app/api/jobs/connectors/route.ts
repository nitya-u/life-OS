import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/jobs/auth";
import { runConnectors } from "@/lib/jobs/connectors";

export const maxDuration = 300;

// Called every 10 minutes by Supabase pg_cron (see *_connectors_scheduler.sql).
export async function POST(req: Request) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(await runConnectors());
}
export const GET = POST;
