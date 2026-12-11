import "server-only";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { adminClient } from "../supabase/admin";
import { claude, FALLBACK } from "../brain/claude";
import { env } from "../env";
import { knowledgeText } from "../life/knowledge";
import { weekSummary } from "./stats";
import { sendPush } from "./push";
import { trainingDigest } from "./training";

const ReviewSchema = z.object({
  headline: z.string().describe("One encouraging, honest sentence about the week, under 15 words"),
  summary: z.string().describe("Markdown, 4-8 short lines: training vs his 4 gym + 2 sport target, food (calories and protein vs targets, how many days logged), recovery and sleep, water, weight trend toward his goal"),
  suggestions: z
    .array(
      z.object({
        area: z.enum(["training", "food", "recovery", "sleep", "water", "weight", "logging"]),
        change: z.string().describe("A specific change for next week, e.g. 'Move Thursday's gym to 7 AM: you skipped both evening sessions'"),
        why: z.string().describe("The evidence from this week in a few words"),
      }),
    )
    .describe("2-4 concrete, doable changes, most important first"),
  plan_update_needed: z.boolean().describe("True if the workout or diet plan itself should change (not just adherence)"),
});

const SYSTEM = `You are Martha, Nitya's assistant and health coach inside Haven. Nitya is a man (he/him). Review his health week the way a good personal coach would: warm, specific, evidence-based, never preachy.
Compare what happened with his goals, targets and current plans. Use Whoop (recovery, strain, sleep, calories burned) together with logged meals and water. Calories in vs burned only count on days he logged meals; say if logging was too thin to judge.
When <training> has logged gym sets, judge training by them too: weekly sets per body part against the targets (abs, shoulders and arms are his focus), lifts that went up, stalled or hit a new best, and long rests. Give one or two specific progression calls (e.g. "Lateral raise: go to 10 kg"). If nothing is logged, suggest using training mode.
Respect his constraints (injuries, vegetarian main meals). Suggest changes that fit his real week, not an ideal one. Don't invent numbers.`;

/** Writes (or rewrites) the health review for a week and tells Nitya. */
export async function writeHealthReview(weekStart: string, opts: { notify?: boolean } = {}) {
  const db = adminClient();
  const [summary, knowledge, training] = await Promise.all([weekSummary(db, weekStart), knowledgeText(), trainingDigest().catch(() => null)]);
  const response = await claude("health-review").beta.messages.parse({
    model: env.claudeModel(),
    max_tokens: 6000,
    ...FALLBACK,
    output_config: { effort: "medium", format: betaZodOutputFormat(ReviewSchema) },
    system: SYSTEM,
    messages: [{ role: "user", content: `<knowledge>\n${knowledge}\n</knowledge>\n<week>\n${JSON.stringify(summary)}\n</week>\n<training>\n${JSON.stringify(training)}\n</training>\nReview this week.` }],
  });
  const r = response.parsed_output;
  if (!r) throw new Error("Martha couldn't write the health review.");
  const stats = { training: summary.training, averages: summary.averages, days_with_meals_logged: summary.days_with_meals_logged, plan_update_needed: r.plan_update_needed, headline: r.headline };
  const { error } = await db.from("health_reviews").upsert({ week_start: weekStart, summary: r.summary, suggestions: r.suggestions, stats, created_at: new Date().toISOString() });
  if (error) throw error;
  if (opts.notify) await sendPush({ title: "Your health week", body: r.headline, url: "/health#review", tag: "health-review" }).catch(() => null);
  return { headline: r.headline, summary: r.summary, suggestions: r.suggestions, plan_update_needed: r.plan_update_needed };
}
