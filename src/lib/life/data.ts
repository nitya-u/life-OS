import "server-only";
import { serverClient } from "@/lib/supabase/server";
import { todayRange } from "@/lib/time";
import { addDays, istInstant, weekStartIST, ymdIST } from "./format";
import { guessLane, type Lane, LANES } from "./lanes";
import { horizonOf, type Horizon } from "./horizon";
import { addMonths, checklist, monthEnd, monthStart, monthTotals, perMonth, type FixedItem } from "@/lib/money/ledger";

export type DB = Awaited<ReturnType<typeof serverClient>>;

export type TaskItem = {
  id: string;
  title: string;
  details: string | null;
  status: string;
  priority: number;
  due_at: string | null;
  owner: string;
  lane: Lane;
  category: string | null;
  quest_id: string | null;
  income_estimate: number | null;
  blocking_others: boolean;
  waiting_since: string | null;
  created_at: string;
  business: { slug: string; name: string } | null;
  assignee: { id: string; name: string } | null;
  thread_subject: string | null;
  external_url: string | null;
  source?: string | null;
  horizon: Horizon | null;
  blocked_on: string | null;
  estimate_min: number | null;
};

const TASK_COLS_BASE =
  "id, title, details, status, priority, due_at, owner, source, lane, category, quest_id, income_estimate, blocking_others, waiting_since, created_at, businesses(slug, name), assignee:people!tasks_assignee_id_fkey(id, name), threads(subject)";
/** horizon/blocked_on arrive with migration 20261208700000; until it's applied, reads fall back to the base columns. */
const TASK_COLS = `${TASK_COLS_BASE}, estimate_min, horizon, blocked_on`;
let horizonCols = true;
async function selectTasks<T>(build: (cols: string) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  if (horizonCols) {
    const r = await build(TASK_COLS);
    if (!r.error || !/horizon|blocked_on|estimate_min/.test(r.error.message)) return r;
    horizonCols = false;
  }
  return build(TASK_COLS_BASE);
}

type RawTask = Omit<TaskItem, "lane" | "business" | "assignee" | "thread_subject" | "external_url" | "horizon" | "blocked_on" | "estimate_min"> & {
  horizon?: Horizon | null;
  blocked_on?: string | null;
  estimate_min?: number | null;
  lane: string | null;
  businesses: { slug: string; name: string } | null;
  assignee: { id: string; name: string } | null;
  threads: { subject: string | null } | null;
  external_url?: string | null;
};

function toTask(r: RawTask): TaskItem {
  return {
    ...r,
    income_estimate: r.income_estimate == null ? null : Number(r.income_estimate),
    lane: guessLane({ lane: r.lane, category: r.category, owner: r.owner, blocking_others: r.blocking_others, business_slug: r.businesses?.slug, title: r.title }),
    business: r.businesses,
    assignee: r.assignee,
    thread_subject: r.threads?.subject ?? null,
    external_url: r.external_url ?? null,
    horizon: r.horizon ?? null,
    blocked_on: r.blocked_on ?? null,
    estimate_min: r.estimate_min ?? null,
  };
}

export async function db(): Promise<DB> {
  return serverClient();
}

/** Open tasks that are mine (todo/doing), ranked the way Martha ranks them. */
export async function myOpenTasks(d: DB, opts: { businessId?: string; limit?: number } = {}) {
  const { data, error } = await selectTasks((cols) => {
    let q = d.from("tasks").select(cols).in("status", ["todo", "doing"]).eq("owner", "me").order("priority").order("due_at", { ascending: true, nullsFirst: false }).limit(opts.limit ?? 200);
    if (opts.businessId) q = q.eq("business_id", opts.businessId);
    return q;
  });
  if (error) console.error("myOpenTasks", error.message);
  return rank(((data ?? []) as unknown as RawTask[]).map(toTask));
}

/** Score used across Haven: who's waiting, deadlines, income, priority. Higher first. */
export function score(t: TaskItem, now = Date.now()) {
  const h = horizonOf(t, now).horizon;
  // Same-day work first; long-running / blocked work sinks (it's tracked, not nagged).
  let s = (5 - t.priority) * 10 + (h === "today" ? 40 : h === "long" ? -40 : 0);
  if (t.blocking_others || t.lane === "team") s += 15;
  if (t.waiting_since) s += Math.min(30, (now - new Date(t.waiting_since).getTime()) / 3_600_000 / 2);
  if (t.due_at) {
    const hrs = (new Date(t.due_at).getTime() - now) / 3_600_000;
    s += hrs < 0 ? 35 : hrs < 24 ? 25 : hrs < 72 ? 12 : 0;
  }
  if (t.income_estimate) s += Math.min(20, Math.log10(Math.max(1, t.income_estimate)) * 3);
  if (t.quest_id) s += 6;
  return s;
}

export function rank(tasks: TaskItem[]) {
  const now = Date.now();
  return [...tasks].sort((a, b) => score(b, now) - score(a, now));
}

export type WaitingItem = { id: string; kind: "task" | "reply"; title: string; who: string | null; since: string | null; business: string | null; href: string; horizon?: Horizon; why?: string };

/**
 * Everything where someone is waiting on Nitya right now: threads that need a reply and tasks that
 * block the team. Long-running or stuck work (tax waiting on funds, weeks-overdue ClickUp items) is
 * left out: it lives in the "Long run" list, not in what's waiting today.
 * Order: today's work first, then by Martha's score; replies by how long they've waited.
 */
export async function waitingOnMe(d: DB, businessId?: string): Promise<WaitingItem[]> {
  let rq = d.from("threads").select("id, subject, summary, participants, last_message_at, businesses(name)").eq("status", "needs_reply").neq("source", "meeting").gte("last_message_at", new Date(Date.now() - 14 * 86_400_000).toISOString()).order("last_message_at", { ascending: true }).limit(30);
  if (businessId) rq = rq.eq("business_id", businessId);
  const [{ data: tasks }, { data: threads }] = await Promise.all([
    selectTasks((cols) => {
      let tq = d.from("tasks").select(cols).in("status", ["inbox", "todo", "doing"]).eq("owner", "me").or("blocking_others.eq.true,lane.eq.team,category.eq.Operational").limit(80);
      if (businessId) tq = tq.eq("business_id", businessId);
      return tq;
    }),
    rq,
  ]);
  const now = Date.now();
  const replies: WaitingItem[] = [];
  for (const r of (threads ?? []) as unknown as { id: string; subject: string | null; participants: { name?: string; email?: string }[]; last_message_at: string | null; businesses: { name: string } | null }[]) {
    const p = Array.isArray(r.participants) ? r.participants.find((x) => x.name || x.email) : null;
    replies.push({ id: r.id, kind: "reply", title: r.subject ?? "(no subject)", who: p?.name ?? p?.email ?? null, since: r.last_message_at, business: r.businesses?.name ?? null, href: `/inbox#t-${r.id}`, horizon: "today" });
  }
  const ranked = rank(((tasks ?? []) as unknown as RawTask[]).map(toTask))
    .map((t) => ({ t, h: horizonOf(t, now) }))
    .filter((x) => x.h.horizon !== "long");
  const items: WaitingItem[] = ranked.map(({ t, h }) => ({
    id: t.id,
    kind: "task",
    title: t.title,
    who: t.assignee?.name ?? null,
    // How long someone has been waiting, not how old the ClickUp card is.
    since: t.waiting_since ?? (t.due_at && new Date(t.due_at).getTime() < now ? t.due_at : t.created_at),
    business: t.business?.name ?? null,
    href: `/today#task-${t.id}`,
    horizon: h.horizon,
    why: h.why,
  }));
  const todayTasks = items.filter((i) => i.horizon === "today");
  const rest = items.filter((i) => i.horizon !== "today");
  return [...todayTasks, ...replies, ...rest];
}

/** Things Nitya handed to someone else and is waiting on. */
export async function iAmWaitingOn(d: DB, businessId?: string) {
  const { data } = await selectTasks((cols) => {
    let q = d.from("tasks").select(`${cols}, updated_at, last_update_text, last_update_by, last_update_at`).or("status.eq.waiting,and(owner.eq.delegate,status.in.(todo,doing))").order("updated_at", { ascending: true }).limit(60);
    if (businessId) q = q.eq("business_id", businessId);
    return q;
  });
  return ((data ?? []) as unknown as (RawTask & { updated_at: string; last_update_text: string | null; last_update_by: string | null; last_update_at: string | null })[]).map((r) => ({
    ...toTask(r),
    updated_at: r.updated_at,
    last_update_text: r.last_update_text,
    last_update_by: r.last_update_by,
    last_update_at: r.last_update_at,
  }));
}

export type EventItem = { id: string; external_id: string | null; title: string | null; starts_at: string; ends_at: string; all_day: boolean; kind: string; business: string | null; account: string | null };

export async function eventsBetween(d: DB, startISO: string, endISO: string): Promise<EventItem[]> {
  const { data } = await d
    .from("calendar_events")
    .select("id, external_event_id, title, starts_at, ends_at, all_day, kind, status, businesses(name), calendars(connected_accounts(external_account_id))")
    .lt("starts_at", endISO)
    .gt("ends_at", startISO)
    .neq("status", "cancelled")
    .order("starts_at")
    .limit(400);
  return ((data ?? []) as unknown as { id: string; external_event_id: string | null; title: string | null; starts_at: string; ends_at: string; all_day: boolean; kind: string; businesses: { name: string } | null; calendars: { connected_accounts: { external_account_id: string } | null } | null }[]).map((e) => ({
    id: e.id,
    external_id: e.external_event_id,
    title: e.title,
    starts_at: e.starts_at,
    ends_at: e.ends_at,
    all_day: e.all_day,
    kind: e.kind,
    business: e.businesses?.name ?? null,
    account: e.calendars?.connected_accounts?.external_account_id ?? null,
  }));
}

export function eventLane(kind: string): Lane {
  return kind === "workout" ? "fitness" : kind === "personal" ? "family" : kind === "focus" ? "goal" : "team";
}

export type PlanBlock = { id: string; starts_at: string; ends_at: string; lane: Lane; title: string; reason: string | null; task_ids: string[]; quest_id: string | null; outcome: string | null; google_event_id: string | null; parked: boolean; moved_note: string | null };
/** blocks: the ones on the calendar; parked: ones the scheduler couldn't fit (or a real workout covers). */
export type WeekPlan = { id: string; week_start: string; version: number; status: string; summary: string | null; balance: Record<string, number>; created_at: string; approved_at: string | null; blocks: PlanBlock[]; parked: PlanBlock[] };

export async function latestPlan(d: DB, weekStart: string): Promise<WeekPlan | null> {
  const { data: plan } = await d.from("week_plans").select("id, week_start, version, status, summary, balance, created_at, approved_at").eq("week_start", weekStart).neq("status", "superseded").order("version", { ascending: false }).limit(1).maybeSingle();
  if (!plan) return null;
  const { data: blocks } = await d.from("plan_blocks").select("id, starts_at, ends_at, lane, title, reason, task_ids, quest_id, outcome, google_event_id, parked, moved_note").eq("plan_id", plan.id).order("starts_at");
  const all = (blocks ?? []) as PlanBlock[];
  return { ...(plan as Omit<WeekPlan, "blocks" | "parked">), blocks: all.filter((b) => !b.parked), parked: all.filter((b) => b.parked) };
}

export type Quest = { id: string; title: string; lane: Lane; why: string | null; goal: string | null; plan: { step: string; done?: boolean }[]; system: string | null; weekly_hours: number | null; metric: string | null; progress: number; quarter: string | null; ends_on: string | null; status: string; raises_income: boolean; area: { name: string; slug: string } | null };

export async function activeQuests(d: DB): Promise<Quest[]> {
  const { data } = await d.from("quests").select("id, title, lane, why, goal, plan, system, weekly_hours, metric, progress, quarter, ends_on, status, raises_income, life_areas(name, slug)").in("status", ["active", "paused"]).order("created_at");
  return ((data ?? []) as unknown as (Omit<Quest, "area"> & { life_areas: Quest["area"] })[]).map((q) => ({ ...q, area: q.life_areas }));
}

/** Planned vs actual hours per lane for a week. Actual = past calendar events + kept blocks. */
export async function weekBalance(d: DB, weekStart = weekStartIST()) {
  const start = istInstant(weekStart, "00:00");
  const end = istInstant(addDays(weekStart, 7), "00:00");
  const [plan, events, ideal] = await Promise.all([latestPlan(d, weekStart), eventsBetween(d, start, end), d.from("settings").select("value").eq("key", "ideal_week").maybeSingle()]);
  const planned = Object.fromEntries(LANES.map((l) => [l, 0])) as Record<Lane, number>;
  const actual = Object.fromEntries(LANES.map((l) => [l, 0])) as Record<Lane, number>;
  const now = Date.now();
  for (const b of plan?.blocks ?? []) {
    const h = (new Date(b.ends_at).getTime() - new Date(b.starts_at).getTime()) / 3_600_000;
    planned[b.lane] += h;
    if (new Date(b.ends_at).getTime() < now && b.outcome !== "skipped" && b.outcome !== "moved") actual[b.lane] += h;
  }
  const mine = new Set((plan?.blocks ?? []).map((b) => b.google_event_id).filter(Boolean));
  for (const e of events) {
    if (mine.has(e.external_id)) continue;
    if (e.all_day || new Date(e.ends_at).getTime() > now) continue;
    const h = (new Date(e.ends_at).getTime() - new Date(e.starts_at).getTime()) / 3_600_000;
    if (h > 0 && h < 12) actual[eventLane(e.kind)] += h;
  }
  const target = ((ideal.data?.value as { lanes?: Record<string, number> } | null)?.lanes ?? {}) as Partial<Record<Lane, number>>;
  return { planned, actual, target, plan };
}

export async function healthDays(d: DB, days = 14) {
  const { data } = await d.from("health_daily").select("day, recovery_pct, hrv_ms, resting_hr, sleep_hours, sleep_performance_pct, sleep_need_hours, day_strain").gte("day", addDays(ymdIST(), -(days - 1))).lte("day", ymdIST()).order("day");
  return data ?? [];
}

export async function todayEvents(d: DB) {
  const { start, end } = todayRange();
  return eventsBetween(d, start, end);
}

export async function suggestions(d: DB, limit = 10) {
  const { data } = await d
    .from("delegation_suggestions")
    .select("id, reason, minutes_saved, confidence, created_at, tasks(id, title, due_at, source, businesses(name)), people(id, name, role)")
    .eq("status", "suggested")
    .order("created_at", { ascending: false })
    .limit(limit);
  return (data ?? []) as unknown as {
    id: string;
    reason: string;
    minutes_saved: number | null;
    confidence: number | null;
    tasks: { id: string; title: string; due_at: string | null; source?: string | null; businesses: { name: string } | null } | null;
    people: { id: string; name: string; role: string | null } | null;
  }[];
}

export async function moneyMonth(d: DB) {
  const today = ymdIST();
  const start = monthStart(today);
  const end = monthEnd(today);
  // Payments from the last 15 months, so an overdue yearly cost still shows as paid.
  const paySince = addMonths(start, -15);
  const [{ data: recurring }, { data: spent }, { data: inv }, { data: goals }, { data: payments }, { data: receipts }, { data: accounts }] = await Promise.all([
    d.from("recurring_items").select("id, name, kind, amount, currency, cadence, category, owner, next_due, due_day, account, personal, source, notes").eq("active", true).order("amount", { ascending: false }),
    d.from("expenses").select("id, amount, currency, category, merchant, spent_at, paid_by, account").is("business_id", null).gte("spent_at", istInstant(start, "00:00")).order("spent_at", { ascending: false }),
    d.from("investments").select("id, name, kind, institution, value, currency, monthly_contribution, owner, as_of").order("value", { ascending: false }),
    d.from("money_goals").select("id, name, target, saved, currency, target_date, owner").order("target_date", { ascending: true, nullsFirst: false }),
    d.from("fixed_payments").select("id, recurring_id, period, amount, currency, paid_on, account, source").gte("period", paySince).order("paid_on", { ascending: false }),
    d.from("income_receipts").select("id, amount, currency, kind, account, received_on, from_name, source, notes").gte("received_on", start).lte("received_on", end).order("received_on", { ascending: false }),
    d.from("money_accounts").select("key, name, holder, bank, role").eq("active", true).order("sort"),
  ]);
  const rec = (recurring ?? []).map((r) => ({ ...r, amount: Number(r.amount), personal: r.personal !== false }));
  const fixedItems = rec.filter((r) => r.kind === "expense") as (FixedItem & (typeof rec)[number])[];
  const { rows, later } = checklist(fixedItems, (payments ?? []).map((p) => ({ ...p, amount: Number(p.amount) })), today);
  const got = (receipts ?? []).map((r) => ({ ...r, amount: Number(r.amount) }));
  const t = monthTotals({ rows, receipts: got, spent: (spent ?? []).map((e) => ({ ...e, amount: Number(e.amount) })) });
  const inr = (r: { currency: string }) => r.currency === "INR";
  const invested = (inv ?? []).filter(inr).reduce((s, i) => s + Number(i.value), 0);
  const byCategory = new Map<string, number>();
  for (const e of (spent ?? []).filter(inr)) byCategory.set(e.category ?? "Other", (byCategory.get(e.category ?? "Other") ?? 0) + Number(e.amount));
  for (const r of rows) if (r.paid && r.personal && inr(r)) byCategory.set("Fixed costs", (byCategory.get("Fixed costs") ?? 0) + Number(r.paid.amount));
  return {
    today,
    recurring: rec,
    checklist: rows,
    later,
    expectedIncome: rec.filter((r) => r.kind === "income"),
    receipts: got,
    accounts: accounts ?? [],
    spent: spent ?? [],
    investments: inv ?? [],
    goals: goals ?? [],
    ...t,
    invested,
    byCategory: [...byCategory.entries()].sort((a, b) => b[1] - a[1]),
    perMonth,
  };
}

export async function compass(d: DB) {
  const { data } = await d.from("life_compass").select("values_text, future_sketch, this_year, income_target_monthly, income_currency, onboarding_step, updated_at").eq("id", 1).maybeSingle();
  return data;
}

export async function brief(d: DB) {
  const { data } = await d.from("briefs").select("day, body, created_at").eq("day", ymdIST()).maybeSingle();
  return data as { day: string; created_at: string; body: { headline?: string; focus?: string; protect?: string[]; note?: string; energy?: string; as_of?: string } } | null;
}

export async function partnerRequestsOpen(d: DB) {
  const { data } = await d.from("partner_requests").select("id, body, kind, status, due_on, created_at, response").in("status", ["new", "accepted"]).order("created_at", { ascending: false }).limit(20);
  return data ?? [];
}

/** Tasks closed per IST day for the last `days` days (Nitya's and the team's), for the growth chart. */
export async function doneByDay(d: DB, days = 14) {
  const from = addDays(ymdIST(), -(days - 1));
  const { data } = await d.from("tasks").select("completed_at, owner").eq("status", "done").gte("completed_at", istInstant(from, "00:00")).limit(2000);
  const out = Array.from({ length: days }, (_, i) => ({ day: addDays(from, i), mine: 0, team: 0 }));
  for (const r of data ?? []) {
    const day = ymdIST(new Date(r.completed_at as string));
    const row = out.find((x) => x.day === day);
    if (row) row[r.owner === "me" ? "mine" : "team"]++;
  }
  return out;
}

export type BusinessPulse = { slug: string; name: string; status: string | null; priority: number | null; overdue: number; today: number; week: number; long: number; team: number; replies: number; done7: number };

/** Per business: what's open and where it stands, for detailed health bars instead of a single dot. */
export async function businessPulse(d: DB): Promise<BusinessPulse[]> {
  const since7 = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [{ data: biz }, open, { data: threads }, { data: done }] = await Promise.all([
    d.from("businesses").select("id, slug, name, status, priority").eq("active", true).order("priority", { ascending: true, nullsFirst: false }),
    selectTasks((cols) => d.from("tasks").select(`${cols}, business_id`).in("status", ["inbox", "todo", "doing", "waiting"]).in("owner", ["me", "delegate"]).limit(800)),
    d.from("threads").select("business_id").eq("status", "needs_reply").neq("source", "meeting").gte("last_message_at", new Date(Date.now() - 14 * 86_400_000).toISOString()).limit(300),
    d.from("tasks").select("business_id").eq("status", "done").gte("completed_at", since7).limit(1000),
  ]);
  const now = Date.now();
  const rows = new Map<string, BusinessPulse>();
  for (const b of biz ?? []) rows.set(b.id, { slug: b.slug, name: b.name, status: b.status, priority: b.priority, overdue: 0, today: 0, week: 0, long: 0, team: 0, replies: 0, done7: 0 });
  for (const r of (open.data ?? []) as unknown as (RawTask & { business_id: string | null; owner: string })[]) {
    const row = r.business_id ? rows.get(r.business_id) : null;
    if (!row) continue;
    const t = toTask(r);
    if (t.status === "waiting" || r.owner === "delegate") {
      if (t.status !== "inbox") row.team++;
      continue;
    }
    const h = horizonOf(t, now).horizon;
    if (h === "long") row.long++;
    else if (t.due_at && new Date(t.due_at).getTime() < now) row.overdue++;
    else row[h]++;
  }
  for (const t of threads ?? []) if (t.business_id && rows.has(t.business_id)) rows.get(t.business_id)!.replies++;
  for (const t of done ?? []) if (t.business_id && rows.has(t.business_id)) rows.get(t.business_id)!.done7++;
  return [...rows.values()].filter((r) => r.slug !== "personal" || r.overdue + r.today + r.week + r.long + r.team + r.replies > 0);
}
