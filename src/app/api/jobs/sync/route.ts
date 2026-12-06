import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/jobs/auth";
import { runSync } from "@/lib/jobs/sync";

export const maxDuration = 300;

// Called every 5 minutes by Supabase pg_cron (see supabase/migrations/*_scheduler.sql).
export async function POST(req: Request) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(await runSync());
}
export const GET = POST;
