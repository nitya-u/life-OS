import "server-only";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { adminClient } from "@/lib/supabase/admin";
import { claude, FALLBACK } from "@/lib/brain/claude";
import { env } from "@/lib/env";
import { TZ } from "@/lib/time";
import { LANES } from "./lanes";
import { horizonOf } from "./horizon";
import { knowledgeText } from "./knowledge";
import { ymdIST, dayLabel } from "./format";

const TriageSchema = z.object({
  tasks: z.array(
    z.object({
      ref: z.string().describe("T-ref from the list"),
      lane: z.enum(LANES).describe("team: someone is waiting / operational; goal: moves a quest or long-term/strategic/growth work; fitness; family; admin: personal life admin"),
      quest_id: z.string().nullable().describe("Id of the quest this moves, or null"),
      blocking_others: z.boolean().describe("True if a team member, client or partner is waiting on Nitya for this"),
      income_estimate: z.number().nullable().describe("Rough INR value this could bring in (proposal, renewal, invoice, sale), else null"),
      estimate_min: z.number().nullable().describe("Minutes it'll likely take Nitya"),
      delegate_to: z.string().nullable().describe("Person id from the team list if someone else should do this, else null. Only when it clearly fits their role and Nitya's own judgement isn't needed."),
      delegate_reason: z.string().nullable().describe("Why them, in a few words, e.g. 'Rahela handles vendor quotes'"),
    }),
  ),
});

const SYSTEM = `You are Martha, Nitya's chief of staff. Classify Nitya's open tasks so Haven can plan the week, and suggest delegation where it protects Nitya's time.
Use everything you know about Nitya (notes, habits, the meaning behind what they say), quests, and the team list. ClickUp Category maps: Operational -> team lane, Strategic/Growth -> goal lane (Growth usually raises income).
Delegation: suggest only when a named team member clearly fits (role/strengths/past notes) and the task doesn't need Nitya's own judgment, relationships or sign-off. Be selective: a few good suggestions beat many weak ones.`;

/** Classifies unclassified open tasks and refreshes delegation suggestions. */
export async function triageTasks(limit = 40) {
  const db = adminClient();
  const { data: tasks } = await db
    .from("tasks")
    .select("id, title, details, priority, due_at, category, owner, businesses(slug), threads(subject)")
    .in("status", ["inbox", "todo", "doing"])
    .eq("owner", "me")
    .is("classified_at", null)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (!tasks?.length) return { classified: 0, suggested: 0 };
  const knowledge = await knowledgeText({ includePeople: true });
  const refs = new Map<string, string>();
  const lines = (tasks as unknown as { id: string; title: string; details: string | null; priority: number; due_at: string | null; category: string | null; businesses: { slug: string } | null; threads: { subject: string | null } | null }[]).map((t, i) => {
    refs.set(`T${i + 1}`, t.id);
    return `T${i + 1}: ${t.title}${t.details ? ` — ${t.details.slice(0, 200)}` : ""} | P${t.priority}${t.due_at ? ` | due ${t.due_at.slice(0, 10)}` : ""}${t.category ? ` | ClickUp category ${t.category}` : ""}${t.businesses ? ` | ${t.businesses.slug}` : ""}${t.threads?.subject ? ` | from email "${t.threads.subject}"` : ""}`;
  });
  const response = await claude("triage").beta.messages.parse({
    model: env.claudeModel(),
    max_tokens: 8000,
    ...FALLBACK,
    output_config: { effort: "low", format: betaZodOutputFormat(TriageSchema) },
    system: SYSTEM,
    messages: [{ role: "user", content: `<knowledge>\n${knowledge}\n</knowledge>\n<tasks>\n${lines.join("\n")}\n</tasks>` }],
  });
  const out = response.parsed_output;
  if (!out) return { classified: 0, suggested: 0 };
  const { data: people } = await db.from("people").select("id");
  const personIds = new Set((people ?? []).map((p) => p.id));
  const { data: quests } = await db.from("quests").select("id");
  const questIds = new Set((quests ?? []).map((q) => q.id));
  let classified = 0;
  let suggested = 0;
  for (const t of out.tasks) {
    const id = refs.get(t.ref);
    if (!id) continue;
    await db
      .from("tasks")
      .update({
        lane: t.lane,
        quest_id: t.quest_id && questIds.has(t.quest_id) ? t.quest_id : null,
        blocking_others: t.blocking_others,
        income_estimate: t.income_estimate,
        estimate_min: t.estimate_min ? Math.round(t.estimate_min) : null,
        classified_at: new Date().toISOString(),
        ...(t.blocking_others ? { waiting_since: new Date().toISOString() } : {}),
      })
      .eq("id", id);
    classified++;
    if (t.delegate_to && personIds.has(t.delegate_to)) {
      const { error } = await db
        .from("delegation_suggestions")
        .upsert({ task_id: id, person_id: t.delegate_to, reason: t.delegate_reason ?? "Fits their role", minutes_saved: t.estimate_min ? Math.round(t.estimate_min) : null, status: "suggested" }, { onConflict: "task_id", ignoreDuplicates: true });
      if (!error) suggested++;
    }
  }
  return { classified, suggested };
}

const BriefSchema = z.object({
  headline: z.string().describe("One line greeting + the shape of the day, as Martha, e.g. 'Recovery is strong and the morning is clear: a good day for the Aeries proposal.'"),
  focus: z.string().describe("The one thing that moves a goal today"),
  protect: z.array(z.string()).describe("1-3 things protected today (workout, family time, focus hour)"),
  note: z.string().nullable().describe("One nudge or heads-up (a deadline, someone waiting long, a habit slipping), or null"),
});

type HealthRow = { day: string; recovery_pct: number | null; sleep_hours: number | null; sleep_performance_pct: number | null; hrv_ms: number | null; day_strain: number | null };

/** What the brief may say about today's body: only today's Whoop row, never an earlier day's. */
function healthPrompt(day: string, rows: HealthRow[]) {
  const today = rows.find((r) => r.day === day && r.recovery_pct != null);
  const earlier = rows.filter((r) => r.day < day);
  const now = today
    ? `TODAY (last night's sleep): recovery ${today.recovery_pct}%, sleep ${today.sleep_hours ?? "?"}h${today.sleep_performance_pct != null ? ` (${today.sleep_performance_pct}% of need)` : ""}, HRV ${today.hrv_ms != null ? Math.round(today.hrv_ms) : "?"} ms`
    : "TODAY: Whoop hasn't scored last night's sleep yet. Don't quote any recovery or sleep number.";
  const past = earlier.map((h) => `${h.day}: recovery ${h.recovery_pct ?? "?"}%, sleep ${h.sleep_hours ?? "?"}h`).join("; ");
  return `${now}\nEarlier days, for trend only (never quote these as today's): ${past || "none"}`;
}

/** The Whoop numbers a brief was written from, so a later score can trigger a rewrite. */
export type BriefBasis = { day: string; recovery_pct: number | null; sleep_hours: number | null };

/** Writes today's 8 AM brief. Pulls Whoop first so the brief and the recovery ring read the same record. */
export async function writeBrief(opts: { syncWhoop?: boolean } = {}) {
  const db = adminClient();
  const day = ymdIST();
  const nowIso = new Date().toISOString();
  const nowHHMM = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
  const midday = nowHHMM >= "11:00";
  if (opts.syncWhoop !== false) {
    const { syncWhoop } = await import("@/lib/whoop/whoop");
    await syncWhoop(2, { skipBriefCheck: true }).catch((e) => console.error("brief: whoop sync", e));
  }
  const start = new Date(`${day}T00:00:00+05:30`).toISOString();
  const end = new Date(`${day}T23:59:59+05:30`).toISOString();
  const [events, tasks, waiting, health, plan, knowledge] = await Promise.all([
    db.from("calendar_events").select("title, starts_at, ends_at, kind").lt("starts_at", end).gt("ends_at", start).neq("status", "cancelled").order("starts_at"),
    db.from("tasks").select("title, priority, due_at, lane, blocking_others, created_at, horizon, blocked_on").in("status", ["todo", "doing"]).eq("owner", "me").order("priority").limit(40),
    db.from("threads").select("subject, last_message_at").eq("status", "needs_reply").neq("source", "meeting").gte("last_message_at", new Date(Date.now() - 14 * 86_400_000).toISOString()).order("last_message_at").limit(15),
    db.from("health_daily").select("day, recovery_pct, sleep_hours, sleep_performance_pct, hrv_ms, day_strain").lte("day", day).order("day", { ascending: false }).limit(4),
    db.from("plan_blocks").select("title, lane, starts_at, ends_at, week_plans!inner(status)").gte("starts_at", start).lt("starts_at", end).eq("parked", false).neq("week_plans.status", "superseded").order("starts_at"),
    knowledgeText(),
  ]);
  const t = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
  // Later in the day the brief is rewritten for what's LEFT: past meetings are marked done, not "up next".
  const tag = (s: string, e: string) => (e <= nowIso ? " (done)" : s <= nowIso ? " (now)" : "");
  type T = { title: string; priority: number; due_at: string | null; lane: string; blocking_others: boolean; created_at: string; horizon?: string | null; blocked_on?: string | null };
  const taskRows = ((tasks.data ?? []) as T[]).map((x) => ({ ...x, h: horizonOf(x) }));
  const fmtTask = (x: (typeof taskRows)[number]) => `${x.title} (P${x.priority}${x.due_at ? `, due ${x.due_at.slice(0, 10)}` : ""}${x.blocking_others ? ", someone waiting" : ""}${x.blocked_on ? `, blocked on ${x.blocked_on}` : ""})`;
  const prompt = `<today>${dayLabel(day)}</today>
<now>${nowHHMM} IST${midday ? " (this is a midday refresh: write for the rest of today only)" : ""}</now>
<knowledge>\n${knowledge}\n</knowledge>
<calendar>${(events.data ?? []).map((e) => `${t(e.starts_at)}-${t(e.ends_at)} ${e.title} [${e.kind}]${tag(e.starts_at, e.ends_at)}`).join("; ") || "nothing"}</calendar>
<plan>${(plan.data ?? []).map((b) => `${t(b.starts_at)} ${b.title} [${b.lane}]${tag(b.starts_at, b.ends_at)}`).join("; ") || "no plan yet"}</plan>
<tasks_today>${taskRows.filter((x) => x.h.horizon === "today").map(fmtTask).join("; ") || "none"}</tasks_today>
<tasks_this_week>${taskRows.filter((x) => x.h.horizon === "week").slice(0, 20).map(fmtTask).join("; ") || "none"}</tasks_this_week>
<long_running_or_blocked>${taskRows.filter((x) => x.h.horizon === "long").map(fmtTask).join("; ") || "none"} (don't push these as today's work; mention one only if it's newly unblocked)</long_running_or_blocked>
<replies_owed>${(waiting.data ?? []).map((w) => w.subject).join("; ") || "none"}</replies_owed>
<health>\n${healthPrompt(day, (health.data ?? []) as HealthRow[])}\n</health>`;
  const response = await claude("morning-brief").beta.messages.parse({
    model: env.claudeModel(),
    max_tokens: 2000,
    ...FALLBACK,
    output_config: { effort: "low", format: betaZodOutputFormat(BriefSchema) },
    system: midday
      ? "You are Martha updating Nitya's brief for the rest of today (he's a man; he/him). It is the time in <now>. Warm, brief, specific, no filler, first person as Martha. Start from where the day stands now: what's next, what's left that matters, what can wait. Never call a meeting marked (done) upcoming, and don't say 'good morning' after noon. Only quote recovery, sleep or HRV numbers from the TODAY line of <health>; if it says not scored, don't give numbers."
      : "You are Martha writing Nitya's 8 AM brief (he's a man; he/him). Warm, brief, specific, no filler. Speak in first person as Martha. Only quote recovery, sleep or HRV numbers from the TODAY line of <health>; if it says not scored, don't give numbers.",
    messages: [{ role: "user", content: prompt }],
  });
  if (!response.parsed_output) return null;
  const t0 = ((health.data ?? []) as HealthRow[]).find((r) => r.day === day);
  const basis: BriefBasis = { day, recovery_pct: t0?.recovery_pct ?? null, sleep_hours: t0?.sleep_hours ?? null };
  await db.from("briefs").upsert({ day, body: { ...response.parsed_output, health: basis, as_of: new Date().toISOString() }, created_at: new Date().toISOString() });
  return response.parsed_output;
}

/** How old a brief may get before Home asks for a fresh one, during waking hours (IST). */
export const BRIEF_STALE_MIN = 150;

/**
 * Home calls this after it has rendered: if today's brief is older than BRIEF_STALE_MIN and it's
 * between 9 AM and 9 PM IST, claim it (one writer at a time) and rewrite it for the rest of the day.
 * The next Home load shows the new one.
 */
export async function refreshBriefIfStale() {
  const hhmm = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
  if (hhmm < "09:00" || hhmm > "21:00") return false;
  const db = adminClient();
  const cutoff = new Date(Date.now() - BRIEF_STALE_MIN * 60_000).toISOString();
  // Claim: bump created_at only if it's still stale, so two open tabs don't both pay for a rewrite.
  const { data } = await db.from("briefs").update({ created_at: new Date().toISOString() }).eq("day", ymdIST()).lt("created_at", cutoff).select("day");
  if (!data?.length) return false;
  await writeBrief({ syncWhoop: false }).catch((e) => console.error("brief refresh", e));
  return true;
}

/**
 * Called after each Whoop sync: if today's brief was written before Whoop scored the night
 * (or from different numbers), rewrite it quietly so the brief matches the ring.
 */
export async function refreshBriefIfHealthChanged() {
  const db = adminClient();
  const day = ymdIST();
  const [{ data: b }, { data: h }] = await Promise.all([
    db.from("briefs").select("body").eq("day", day).maybeSingle(),
    db.from("health_daily").select("recovery_pct, sleep_hours").eq("day", day).maybeSingle(),
  ]);
  if (!b || h?.recovery_pct == null) return false;
  const basis = (b.body as { health?: BriefBasis }).health;
  if (basis && basis.recovery_pct === h.recovery_pct && basis.sleep_hours === h.sleep_hours) return false;
  await writeBrief({ syncWhoop: false });
  return true;
}
