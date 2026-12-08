/**
 * Task horizons: how far out a task lives.
 *   today: has to go out today (client proposal, something due/overdue that unblocks people)
 *   week:  normal work, this week
 *   long:  can't be finished in a day, or is stuck on something outside Nitya's control
 *          (e.g. "Professional tax: waiting on funds")
 * Nitya (or Martha) can set it; otherwise Haven guesses from due dates, age and wording.
 * Pure, so it can be unit-tested and used on the client.
 */
export const HORIZONS = ["today", "week", "long"] as const;
export type Horizon = (typeof HORIZONS)[number];

export const HORIZON_LABEL: Record<Horizon, string> = { today: "Today", week: "This week", long: "Long run" };

export type HorizonInput = {
  title: string;
  priority: number;
  due_at: string | null;
  created_at: string;
  blocking_others: boolean;
  horizon?: string | null;
  blocked_on?: string | null;
};

export const isHorizon = (v: unknown): v is Horizon => typeof v === "string" && (HORIZONS as readonly string[]).includes(v);

// Things that go to a client and lose value if they slip a day.
const SAME_DAY = /\b(proposal|quote|quotation|pitch|estimate|presentation|present|deck|contract|sow|scope|invoice to|before .* (today|tonight)|today)\b/i;
// Things that by nature run over days.
const LONG_RUN = /\b(tax|gst|itr|audit|compliance|renewal|registration|trademark|incorporat|visa|passport|insurance claim|loan|migrat|rebuild|redesign|hire|hiring|recruit|strategy document|roadmap)\b/i;

const DAY = 86_400_000;

/** IST calendar day of an instant, as YYYY-MM-DD. */
function istDay(ms: number) {
  return new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 10);
}

export function horizonOf(t: HorizonInput, now = Date.now()): { horizon: Horizon; auto: boolean; why: string } {
  if (isHorizon(t.horizon)) return { horizon: t.horizon, auto: false, why: t.blocked_on ? `Waiting on ${t.blocked_on}` : "Set by you" };
  if (t.blocked_on) return { horizon: "long", auto: true, why: `Waiting on ${t.blocked_on}` };

  const due = t.due_at ? new Date(t.due_at).getTime() : null;
  const age = (now - new Date(t.created_at).getTime()) / DAY;
  const overdueDays = due != null ? (now - due) / DAY : null;

  // Weeks overdue and still open: it's stuck on something, not a today job.
  if (overdueDays != null && overdueDays > 21) return { horizon: "long", auto: true, why: `Overdue ${Math.round(overdueDays)} days, likely stuck` };
  if (due == null && age > 45) return { horizon: "long", auto: true, why: `Open ${Math.round(age)} days` };

  const dueToday = due != null && istDay(due) <= istDay(now);
  const dueSoon = due != null && due - now < 1.5 * DAY;
  if (dueToday && (t.priority <= 2 || t.blocking_others)) return { horizon: "today", auto: true, why: overdueDays && overdueDays > 1 ? `Overdue ${Math.round(overdueDays)}d` : "Due today" };
  if (SAME_DAY.test(t.title) && (t.priority <= 1 || t.blocking_others) && (due == null || dueSoon)) return { horizon: "today", auto: true, why: "Client-facing, should go out today" };
  if (LONG_RUN.test(t.title) && (due == null || due - now > 3 * DAY || (overdueDays ?? 0) > 7)) return { horizon: "long", auto: true, why: "Runs over several days" };
  return { horizon: "week", auto: true, why: due != null ? "Due this week or later" : "Normal" };
}

/** Group tasks by horizon, keeping the incoming order (callers rank first). */
export function byHorizon<T extends HorizonInput>(tasks: T[], now = Date.now()) {
  const out: Record<Horizon, (T & { h: ReturnType<typeof horizonOf> })[]> = { today: [], week: [], long: [] };
  for (const t of tasks) {
    const h = horizonOf(t, now);
    out[h.horizon].push({ ...t, h });
  }
  return out;
}
