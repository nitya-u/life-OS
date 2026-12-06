import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/jobs/auth";
import { runDaily } from "@/lib/jobs/sync";

export const maxDuration = 300;

// Vercel cron, once a day (vercel.json). Hobby plans allow daily crons only.
export async function GET(req: Request) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(await runDaily());
}
