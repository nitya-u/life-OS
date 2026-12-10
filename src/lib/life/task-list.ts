export type TaskListRow = {
  id: string;
  title: string;
  priority: number;
  due_at: string | null;
  status: string;
  owner: string | null;
  horizon: string | null;
  blocked_on: string | null;
  businesses: { slug: string } | null;
  assignee: { name: string } | null;
};

const istDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
const sayDay = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" }).format(d);

/**
 * Open tasks as Martha should read them: Nitya's own, the ones handed off (owner "delegate" or
 * assigned to someone else, e.g. Rahela), and other people's work he only tracks. Due dates are
 * given as IST days with a plain "overdue by N days", because the raw UTC timestamps made a task
 * due Friday read as due Thursday.
 */
export function splitTasks(rows: TaskListRow[], now = new Date()) {
  const today = Date.parse(`${istDay(now)}T00:00:00Z`);
  const due = (iso: string | null) => {
    if (!iso) return {};
    const d = new Date(iso);
    const days = Math.round((Date.parse(`${istDay(d)}T00:00:00Z`) - today) / 86_400_000);
    return { due: sayDay(d), due_in_days: days, ...(days < 0 ? { overdue_days: -days } : {}) };
  };
  const someoneElse = (t: TaskListRow) => !!t.assignee?.name && !/\bnitya\b/i.test(t.assignee.name);
  const brief = (t: TaskListRow) => ({ id: t.id, title: t.title, priority: t.priority, status: t.status, business: t.businesses?.slug ?? null, ...due(t.due_at), ...(t.horizon ? { horizon: t.horizon } : {}), ...(t.blocked_on ? { blocked_on: t.blocked_on } : {}) });
  const mine: ReturnType<typeof brief>[] = [];
  const withTeam: (ReturnType<typeof brief> & { with: string })[] = [];
  const tracking: ReturnType<typeof brief>[] = [];
  for (const t of rows) {
    if (t.owner === "someone_else") tracking.push(brief(t));
    else if (t.owner === "delegate" || t.status === "waiting" || someoneElse(t)) withTeam.push({ ...brief(t), with: t.assignee?.name ?? "the team" });
    else mine.push(brief(t));
  }
  return { today: sayDay(now), mine: mine.slice(0, 40), with_team: withTeam.slice(0, 20), tracking: tracking.slice(0, 15) };
}
