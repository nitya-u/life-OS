import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/jobs/auth";
import { triageTasks, writeBrief } from "@/lib/life/triage";
import { draftWeekPlan, scoreLastWeek } from "@/lib/life/planner";

export const maxDuration = 300;

/**
 * Martha's routines, called by Supabase pg_cron (see 20261207100100_life_jobs.sql):
 *   ?job=triage   every 2 hours: classify new tasks, suggest delegation
 *   ?job=morning  07:45 IST: triage, then write the 8 AM brief
 *   ?job=weekly   Sunday 18:00 IST: score last week's plan, draft next week
 */
async function handle(req: Request) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const job = new URL(req.url).searchParams.get("job") ?? "triage";
  const out: Record<string, unknown> = { job };
  try {
    if (job === "triage" || job === "morning") out.triage = await triageTasks();
    if (job === "morning") out.brief = !!(await writeBrief());
    if (job === "weekly") {
      out.scored = await scoreLastWeek();
      out.plan = await draftWeekPlan();
    }
    return NextResponse.json(out);
  } catch (err) {
    console.error("life job failed", job, err);
    return NextResponse.json({ ...out, error: String((err as Error).message ?? err) }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
