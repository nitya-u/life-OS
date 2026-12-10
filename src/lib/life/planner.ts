import "server-only";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { adminClient } from "@/lib/supabase/admin";
import { claude, FALLBACK } from "@/lib/brain/claude";
import { env } from "@/lib/env";
import { TZ } from "@/lib/time";
import { addDays, istInstant, weekStartIST, ymdIST } from "./format";
import { knowledgeText } from "./knowledge";
import { guessLane, LANES } from "./lanes";
import { reflowSchedule } from "./reflow-run";

const BlockSchema = z.object({
  day: z.string().describe("YYYY-MM-DD, a day in the planned week"),
  start: z.string().describe("HH:MM 24h IST"),
  end: z.string().describe("HH:MM 24h IST"),
  lane: z.enum(LANES),
  title: z.string().describe("Short, specific: 'Unblock slot: 3 replies, vendor approval' or 'Aeries proposal (focused hour)'"),
  task_refs: z.array(z.string()).describe("Refs like T4 of tasks this block works on; empty for workouts/family"),
  quest_id: z.string().nullable().describe("Quest id this block moves, or null"),
  reason: z.string().describe("One short line on why it's here, in Martha's voice"),
});

export const PlanSchema = z.object({
  summary: z.string().describe("2-4 sentences to Nitya, as Martha: the shape of the week, the main trade-off, one thing protected. Warm, brief, specific."),
  blocks: z.array(BlockSchema),
  learned: z.string().nullable().describe("One new observation about how Nitya works, from last week's plan vs actual, worth remembering. Null if nothing new."),
});
export type PlanDraft = z.infer<typeof PlanSchema>;

const SYSTEM = `You are Martha, Nitya's chief of staff, drafting a realistic week plan.
Nitya runs several businesses and wants a week that (1) never leaves the team blocked, (2) protects time for long-term goals (quests), especially income-raising work, (3) protects fitness and (4) family time. There are no hard rules: use judgment and everything you know about Nitya.

How to plan:
- Calendar events are fixed. Never overlap them. Leave 10-15 minute gaps around meetings.
- Each weekday, place one "unblock" slot (lane team, 30-60 min, sized to how much is waiting) early in the working day, so the team isn't stalled.
- Place quest work as focused blocks of 60-120 min, income-raising work early in the week, on high-energy mornings where possible.
- Fitness: place sessions sized by recovery trend and the fitness quest/habit, at the times Nitya actually trains. If none known, early morning or early evening.
- Family: protect evenings and weekend time Nitya has said matter. Don't schedule work on weekend family time unless deadlines force it, and say so.
- Workdays roughly 09:30-19:00 IST unless the ideal week or notes say otherwise. Leave buffer: don't fill more than ~70% of free working time.
- Respect every note in "What Martha knows", including temporary context (e.g. an investor week, travel).
- Tasks with due dates in the week must land before they're due. Overdue tasks go first.
- Keep titles short. Don't invent tasks; you may add generic blocks like "Weekly review" (Sunday, 20 min) and "Inbox zero" if helpful.
- 12 to 35 blocks for a week is typical.`;

type TaskRow = { id: string; title: string; priority: number; due_at: string | null; lane: string | null; category: string | null; owner: string; blocking_others: boolean; quest_id: string | null; income_estimate: number | null; estimate_min: number | null; businesses: { slug: string } | null };

/** Drafts (or redrafts) a week plan. Returns the new plan id. */
export async function draftWeekPlan(opts: { weekStart?: string; instruction?: string; createdBy?: "martha" | "me" } = {}) {
  const db = adminClient();
  const weekStart = opts.weekStart ?? nextPlanningWeek();
  const start = istInstant(weekStart, "00:00");
  const end = istInstant(addDays(weekStart, 7), "00:00");
  const prevWeek = addDays(weekStart, -7);

  const [events, tasks, health, prevPlan, knowledge] = await Promise.all([
    db.from("calendar_events").select("title, starts_at, ends_at, all_day, kind, status, calendars!inner(included)").eq("calendars.included", true).lt("starts_at", end).gt("ends_at", start).neq("status", "cancelled").order("starts_at").limit(300),
    db.from("tasks").select("id, title, priority, due_at, lane, category, owner, blocking_others, quest_id, income_estimate, estimate_min, businesses(slug)").in("status", ["todo", "doing"]).eq("owner", "me").order("priority").limit(80),
    db.from("health_daily").select("day, recovery_pct, sleep_hours, day_strain").gte("day", addDays(ymdIST(), -10)).order("day"),
    db.from("week_plans").select("id, summary").eq("week_start", prevWeek).neq("status", "superseded").order("version", { ascending: false }).limit(1).maybeSingle(),
    knowledgeText(),
  ]);

  const refs = new Map<string, string>();
  const taskLines = ((tasks.data ?? []) as unknown as TaskRow[]).map((t, i) => {
    const ref = `T${i + 1}`;
    refs.set(ref, t.id);
    const lane = guessLane({ lane: t.lane, category: t.category, blocking_others: t.blocking_others, business_slug: t.businesses?.slug, title: t.title });
    return `${ref}: ${t.title} | lane ${lane} | P${t.priority}${t.due_at ? ` | due ${fmt(t.due_at)}` : ""}${t.businesses ? ` | ${t.businesses.slug}` : ""}${t.blocking_others ? " | someone is waiting" : ""}${t.income_estimate ? ` | income ~${t.income_estimate}` : ""}${t.quest_id ? ` | quest ${t.quest_id}` : ""}${t.estimate_min ? ` | ~${t.estimate_min} min` : ""}`;
  });

  let lastWeek = "No plan last week.";
  if (prevPlan.data) {
    const { data: pb } = await db.from("plan_blocks").select("lane, title, outcome, starts_at, ends_at").eq("plan_id", prevPlan.data.id);
    const kept = (pb ?? []).filter((b) => b.outcome === "kept").length;
    const moved = (pb ?? []).filter((b) => b.outcome === "moved").length;
    const skipped = (pb ?? []).filter((b) => b.outcome === "skipped").length;
    lastWeek = `Last week: ${pb?.length ?? 0} blocks; kept ${kept}, moved ${moved}, skipped ${skipped}, unknown ${(pb?.length ?? 0) - kept - moved - skipped}. Skipped/moved: ${(pb ?? [])
      .filter((b) => b.outcome === "skipped" || b.outcome === "moved")
      .slice(0, 12)
      .map((b) => `${b.title} (${fmt(b.starts_at)})`)
      .join("; ") || "none"}`;
  }

  const prompt = `<week>${weekStart} (Monday) to ${addDays(weekStart, 6)} (Sunday), timezone IST</week>
<now>${fmt(new Date().toISOString())}</now>
<knowledge>
${knowledge}
</knowledge>
<calendar>
${(events.data ?? []).map((e) => `${e.all_day ? `${ymdIST(new Date(e.starts_at))} all day` : `${fmt(e.starts_at)}-${fmtTime(e.ends_at)}`} ${e.title ?? "(busy)"} [${e.kind}]`).join("\n") || "No events yet."}
</calendar>
<tasks>
${taskLines.join("\n") || "No open tasks."}
</tasks>
<health>${(health.data ?? []).map((h) => `${h.day}: recovery ${h.recovery_pct ?? "?"}%, sleep ${h.sleep_hours ?? "?"}h, strain ${h.day_strain ?? "?"}`).join("; ") || "No Whoop data yet."}</health>
<last_week>${lastWeek}</last_week>
${opts.instruction ? `<nitya_asked>${opts.instruction}</nitya_asked>` : ""}`;

  const response = await claude("week-plan").beta.messages.parse({
    model: env.deepModel(),
    max_tokens: 16000,
    ...FALLBACK,
    output_config: { effort: "medium", format: betaZodOutputFormat(PlanSchema) },
    system: SYSTEM,
    messages: [{ role: "user", content: prompt }],
  });
  if (!response.parsed_output) throw new Error("Martha couldn't draft the plan this time.");
  const draft = response.parsed_output;

  const blocks = cleanBlocks(draft.blocks, weekStart, []);
  const balance = Object.fromEntries(LANES.map((l) => [l, 0])) as Record<string, number>;
  for (const b of blocks) balance[b.lane] += (new Date(b.ends_at).getTime() - new Date(b.starts_at).getTime()) / 3_600_000;

  const { data: prev } = await db.from("week_plans").select("version").eq("week_start", weekStart).order("version", { ascending: false }).limit(1).maybeSingle();
  await db.from("week_plans").update({ status: "superseded" }).eq("week_start", weekStart).eq("status", "draft");
  const { data: plan, error } = await db
    .from("week_plans")
    .insert({
      week_start: weekStart,
      version: (prev?.version ?? 0) + 1,
      summary: draft.summary,
      balance,
      inputs: { events: events.data?.length ?? 0, tasks: tasks.data?.length ?? 0, instruction: opts.instruction ?? null },
      created_by: opts.createdBy ?? "martha",
    })
    .select("id")
    .single();
  if (error) throw error;
  if (blocks.length) {
    const { error: be } = await db.from("plan_blocks").insert(
      blocks.map((b) => ({
        plan_id: plan.id,
        starts_at: b.starts_at,
        ends_at: b.ends_at,
        lane: b.lane,
        title: b.title,
        reason: b.reason,
        quest_id: b.quest_id && /^[0-9a-f-]{36}$/.test(b.quest_id) ? b.quest_id : null,
        task_ids: b.task_refs.map((r) => refs.get(r)).filter((x): x is string => !!x),
      })),
    );
    if (be) throw be;
  }
  // The model is told to avoid meetings, but it can miss: the shared scheduler moves anything
  // that still overlaps into free time instead of dropping it.
  await reflowSchedule().catch(() => null);
  if (draft.learned) {
    await db.from("martha_notes").insert({ kind: "pattern", body: draft.learned, source: "observed", confidence: 0.6 });
  }
  return plan.id as string;
}

type Busy = { starts_at: string; ends_at: string };

/** Turns model output into valid, non-overlapping blocks inside the week. */
export function cleanBlocks(raw: PlanDraft["blocks"], weekStart: string, busy: Busy[]) {
  const weekEnd = addDays(weekStart, 6);
  const out: (Omit<PlanDraft["blocks"][number], "day" | "start" | "end"> & { starts_at: string; ends_at: string })[] = [];
  const taken: Busy[] = [...busy];
  for (const b of raw) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.day) || b.day < weekStart || b.day > weekEnd) continue;
    if (!/^\d{1,2}:\d{2}$/.test(b.start) || !/^\d{1,2}:\d{2}$/.test(b.end)) continue;
    const s = istInstant(b.day, b.start);
    const e = istInstant(b.day, b.end);
    if (e <= s) continue;
    const clash = taken.some((t) => s < t.ends_at && e > t.starts_at);
    if (clash) continue;
    taken.push({ starts_at: s, ends_at: e });
    out.push({ ...b, starts_at: s, ends_at: e });
  }
  return out.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
}

/** On Fri-Sun Martha plans next week; Mon-Thu she plans the current week. */
export function nextPlanningWeek(now = new Date()) {
  const dow = new Date(`${ymdIST(now)}T12:00:00+05:30`).getUTCDay(); // 0 Sun
  const ws = weekStartIST(now);
  return dow === 0 || dow >= 5 ? addDays(ws, 7) : ws;
}

function fmt(iso: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
}
function fmtTime(iso: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
}

/** Marks last week's blocks kept/skipped by comparing with what happened (tasks done, events present). */
export async function scoreLastWeek(weekStart = addDays(weekStartIST(), -7)) {
  const db = adminClient();
  const { data: plan } = await db.from("week_plans").select("id").eq("week_start", weekStart).eq("status", "approved").order("version", { ascending: false }).limit(1).maybeSingle();
  if (!plan) return 0;
  const { data: blocks } = await db.from("plan_blocks").select("id, task_ids, starts_at, ends_at, lane, outcome").eq("plan_id", plan.id).is("outcome", null);
  let n = 0;
  for (const b of blocks ?? []) {
    if (new Date(b.ends_at).getTime() > Date.now()) continue;
    let outcome: "kept" | "skipped" = "kept";
    if (b.task_ids?.length) {
      const { data: t } = await db.from("tasks").select("status, completed_at").in("id", b.task_ids);
      const done = (t ?? []).filter((x) => x.status === "done").length;
      outcome = done > 0 ? "kept" : "skipped";
    }
    await db.from("plan_blocks").update({ outcome }).eq("id", b.id);
    n++;
  }
  return n;
}

/** A plain-words review of last week (plan vs actual, per lane) for Notion's Weekly reviews database. */
export async function weeklyReviewText(weekStart = addDays(weekStartIST(), -7)) {
  const db = adminClient();
  const { data: plan } = await db.from("week_plans").select("id, summary").eq("week_start", weekStart).eq("status", "approved").order("version", { ascending: false }).limit(1).maybeSingle();
  const { count: done } = await db.from("tasks").select("id", { count: "exact", head: true }).eq("status", "done").gte("completed_at", istInstant(weekStart, "00:00")).lt("completed_at", istInstant(addDays(weekStart, 7), "00:00"));
  const lines = [`Week of ${weekStart}.`, `Tasks completed: ${done ?? 0}.`];
  if (!plan) return { title: `Week of ${weekStart}`, body: [...lines, "No approved plan that week."].join("\n\n") };
  const { data: blocks } = await db.from("plan_blocks").select("lane, outcome, starts_at, ends_at").eq("plan_id", plan.id);
  const by = new Map<string, { kept: number; skipped: number; moved: number; hours: number }>();
  for (const b of blocks ?? []) {
    const r = by.get(b.lane) ?? { kept: 0, skipped: 0, moved: 0, hours: 0 };
    if (b.outcome === "kept" || b.outcome === "skipped" || b.outcome === "moved") r[b.outcome as "kept" | "skipped" | "moved"]++;
    if (b.outcome === "kept") r.hours += (new Date(b.ends_at).getTime() - new Date(b.starts_at).getTime()) / 3_600_000;
    by.set(b.lane, r);
  }
  if (plan.summary) lines.push(`The plan: ${plan.summary}`);
  for (const [lane, r] of by) lines.push(`${lane}: ${r.kept} kept (${Math.round(r.hours * 10) / 10}h), ${r.skipped} skipped, ${r.moved} moved.`);
  return { title: `Week of ${weekStart}`, body: lines.join("\n\n") };
}
