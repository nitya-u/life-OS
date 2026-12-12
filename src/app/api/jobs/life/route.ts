import { notifyNitya } from "@/lib/notify";
import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/jobs/auth";
import { triageTasks, writeBrief } from "@/lib/life/triage";
import { reconcileOpenTasks } from "@/lib/life/reconcile";
import { draftWeekPlan, scoreLastWeek, weeklyReviewText } from "@/lib/life/planner";
import { writeWeeklyReview } from "@/lib/notion/sync";
import { weekStartIST } from "@/lib/life/format";
import { waterNudge } from "@/lib/health/nudges";
import { writeHealthReview } from "@/lib/health/review";
import { sendDailySpend } from "@/lib/spend/report";
import { weeklyMoneyNudge } from "@/lib/money/weekly";
import { morningActionPushes } from "@/lib/app/nudges";

export const maxDuration = 300;

/**
 * Martha's routines, called by Supabase pg_cron (see 20261207100100_life_jobs.sql):
 *   ?job=triage   every 2 hours: classify new tasks, suggest delegation
 *   ?job=morning  07:45 IST: triage, then write the 8 AM brief
 *   ?job=reconcile  close open tasks that later email already resolved (also runs inside triage)
 *   ?job=weekly   Sunday 18:00 IST: score last week's plan, draft next week, health review
 *   ?job=health   every 30 minutes: water reminders (sent only when due)
 *   ?job=spend    08:00 IST: yesterday's Claude API spend by feature, plus month to date
 *   ?job=money    Monday 09:00 IST: weekly statement audit reminder and what's still unpaid
 */
async function handle(req: Request) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const job = new URL(req.url).searchParams.get("job") ?? "triage";
  const out: Record<string, unknown> = { job };
  try {
    // Close tasks that later mail already resolved, before sorting what's left.
    if (job === "triage" || job === "morning" || job === "reconcile") out.reconcile = await reconcileOpenTasks(job === "reconcile" ? 60 : 24, { recheckAll: new URL(req.url).searchParams.get("all") === "1" });
    if (job === "triage" || job === "morning") out.triage = await triageTasks();
    if (job === "morning") {
      const brief = await writeBrief();
      out.brief = !!brief;
      if (brief) {
        const body = [brief.headline, `Focus: ${brief.focus}`, brief.protect.length ? `Protect: ${brief.protect.join(", ")}` : "", brief.note ?? ""].filter(Boolean).join("\n");
        out.briefSent = await notifyNitya({ title: "Good morning", body, url: "/", tag: "brief" }).catch(() => null);
      }
      // Bills due and today's top tasks, each with its own buttons (iPhone app).
      out.actionPushes = await morningActionPushes().catch((e) => ({ error: String((e as Error).message ?? e) }));
    }
    if (job === "health") out.water = await waterNudge();
    if (job === "spend") out.spend = await sendDailySpend();
    if (job === "money") out.money = await weeklyMoneyNudge();
    if (job === "weekly") {
      // Runs Sunday evening, so "this week" is the one that's ending.
      const ending = weekStartIST();
      out.scored = await scoreLastWeek(ending);
      out.plan = await draftWeekPlan();
      // Notion is optional: a missing token shouldn't stop the plan.
      try {
        const r = await weeklyReviewText(ending);
        out.review = await writeWeeklyReview(ending, r.title, r.body);
      } catch (e) {
        out.review_error = String((e as Error).message ?? e);
      }
      try {
        out.health_review = (await writeHealthReview(ending, { notify: true })).headline;
      } catch (e) {
        out.health_review_error = String((e as Error).message ?? e);
      }
    }
    return NextResponse.json(out);
  } catch (err) {
    console.error("life job failed", job, err);
    return NextResponse.json({ ...out, error: String((err as Error).message ?? err) }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
