import "server-only";
import { adminClient } from "../supabase/admin";
import { moneyMonth } from "../life/data";

/** The native Money tab: this month for Nitya and Aishu. Logging is a message to Martha; ticking a fixed cost is a tap. */
export type AppMoney = {
  month: string;
  received: number;
  fixedPaid: number;
  fixedLeft: number;
  paidCount: number;
  dueCount: number;
  variable: number;
  left: number;
  invested: number;
  toReview: number;
  bills: { id: string; name: string; amount: number; due: string | null; overdue: boolean; paidId: string | null; paidOn: string | null; account: string | null }[];
  categories: { name: string; amount: number }[];
  recent: { id: string; text: string; amount: number; at: string; who: string | null }[];
  goals: { name: string; target: number; saved: number; by: string | null }[];
};

export async function buildMoney(): Promise<AppMoney> {
  const d = adminClient();
  const [m, review] = await Promise.all([
    moneyMonth(d as unknown as Parameters<typeof moneyMonth>[0]),
    d.from("statement_lines").select("id", { count: "exact", head: true }).eq("status", "pending"),
  ]);
  const inr = (r: { currency?: string | null }) => (r.currency ?? "INR") === "INR";
  const acct = Object.fromEntries(m.accounts.map((a) => [a.key, a.name.replace(/ account$/, "")]));
  return {
    month: m.today.slice(0, 7),
    received: m.received,
    fixedPaid: m.fixedPaid,
    fixedLeft: m.fixedLeft,
    paidCount: m.paidCount,
    dueCount: m.dueCount,
    variable: m.variable,
    left: m.left,
    invested: m.invested,
    toReview: review.count ?? 0,
    bills: m.checklist
      .filter((r) => r.personal && inr(r))
      .map((r) => ({
        id: r.id,
        name: r.name,
        amount: r.paid ? Number(r.paid.amount) : Number(r.amount),
        due: r.due,
        overdue: r.overdue,
        paidId: r.paid?.id ?? null,
        paidOn: r.paid?.paid_on ?? null,
        account: r.account ? (acct[r.account] ?? r.account) : null,
      }))
      .sort((a, b) => Number(!!a.paidId) - Number(!!b.paidId) || (a.due ?? "9").localeCompare(b.due ?? "9")),
    categories: m.byCategory.slice(0, 8).map(([name, amount]) => ({ name, amount })),
    recent: m.spent
      .filter(inr)
      .slice(0, 12)
      .map((e) => ({ id: e.id as string, text: (e.merchant as string | null) ?? (e.category as string | null) ?? "Spent", amount: Number(e.amount), at: new Date(e.spent_at as string).toISOString(), who: (e.paid_by as string | null) ?? null })),
    goals: m.goals.filter(inr).map((g) => ({ name: g.name as string, target: Number(g.target), saved: Number(g.saved ?? 0), by: (g.target_date as string | null) ?? null })),
  };
}
