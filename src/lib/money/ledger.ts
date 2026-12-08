/**
 * Money is booked only when it actually moves (Nitya, 8 Dec 2026).
 * Fixed costs are a checklist for the month; income counts when it lands.
 * Pure functions, so they can be tested without a database.
 */

export type Cadence = "weekly" | "monthly" | "quarterly" | "yearly";

export type FixedItem = {
  id: string;
  name: string;
  amount: number;
  currency: string;
  cadence: Cadence | string;
  category: string | null;
  owner: string;
  account: string | null;
  personal: boolean;
  next_due: string | null;
  due_day: number | null;
};

export type FixedPayment = { id: string; recurring_id: string; period: string; amount: number; currency: string; paid_on: string; account: string | null; source: string };

export type Receipt = { id: string; amount: number; currency: string; kind: string; account: string | null; received_on: string; from_name: string | null };

export const monthStart = (ymd: string) => `${ymd.slice(0, 7)}-01`;

export function monthEnd(ymd: string) {
  const y = Number(ymd.slice(0, 4));
  const m = Number(ymd.slice(5, 7));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${ymd.slice(0, 7)}-${String(last).padStart(2, "0")}`;
}

/** Move a YYYY-MM-DD forward by whole months, clamping to the month's last day. */
export function addMonths(ymd: string, n: number) {
  const y = Number(ymd.slice(0, 4));
  const m = Number(ymd.slice(5, 7)) - 1 + n;
  const d = Number(ymd.slice(8, 10));
  const ny = y + Math.floor(m / 12);
  const nm = ((m % 12) + 12) % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${ny}-${String(nm + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

const MONTHS: Record<string, number> = { monthly: 1, quarterly: 3, yearly: 12 };

/** Where a fixed cost sits this month: on the checklist, or not due yet. */
export function dueThisMonth(item: Pick<FixedItem, "cadence" | "next_due">, today: string) {
  if (item.cadence === "monthly" || item.cadence === "weekly") return true;
  if (!item.next_due) return false;
  // Due this month, or overdue from an earlier month and still unpaid.
  return item.next_due <= monthEnd(today);
}

/** The date it's due this month, for sorting and "due on the 7th" labels. */
export function dueDate(item: Pick<FixedItem, "cadence" | "next_due" | "due_day">, today: string) {
  if (item.cadence !== "monthly" && item.cadence !== "weekly") return item.next_due;
  if (!item.due_day) return null;
  const last = Number(monthEnd(today).slice(8, 10));
  return `${today.slice(0, 7)}-${String(Math.min(item.due_day, last)).padStart(2, "0")}`;
}

/** After a quarterly or yearly cost is paid, when it's due next. */
export function nextDueAfterPayment(item: Pick<FixedItem, "cadence" | "next_due">, paidOn: string) {
  const step = MONTHS[item.cadence];
  if (!step || item.cadence === "monthly") return item.next_due;
  let next = item.next_due ?? paidOn;
  // Step at least once, and past the payment date (for overdue items paid late).
  do next = addMonths(next, step);
  while (next <= paidOn);
  return next;
}

/** The period a payment belongs to: the month it was due, else the month it was paid. */
export function paymentPeriod(item: Pick<FixedItem, "cadence" | "next_due">, paidOn: string) {
  if ((item.cadence === "quarterly" || item.cadence === "yearly") && item.next_due) return monthStart(item.next_due);
  return monthStart(paidOn);
}

export const perMonth = (amount: number, cadence: string) => (cadence === "weekly" ? amount * 4.33 : cadence === "quarterly" ? amount / 3 : cadence === "yearly" ? amount / 12 : amount);

export type ChecklistRow = FixedItem & { due: string | null; paid: FixedPayment | null; overdue: boolean };

/**
 * This month's fixed-cost checklist. A quarterly or yearly cost that was paid this month
 * stays on the list (ticked) even though its next_due has already moved on.
 */
export function checklist(items: FixedItem[], payments: FixedPayment[], today: string): { rows: ChecklistRow[]; later: FixedItem[] } {
  const start = monthStart(today);
  const end = monthEnd(today);
  const paidThisMonth = new Map<string, FixedPayment>();
  for (const p of payments) {
    const inMonth = p.period === start || (p.paid_on >= start && p.paid_on <= end);
    if (inMonth && !paidThisMonth.has(p.recurring_id)) paidThisMonth.set(p.recurring_id, p);
  }
  const rows: ChecklistRow[] = [];
  const later: FixedItem[] = [];
  for (const it of items) {
    const paid = paidThisMonth.get(it.id) ?? null;
    if (paid || dueThisMonth(it, today)) {
      const due = paid && it.cadence !== "monthly" && it.cadence !== "weekly" ? null : dueDate(it, today);
      rows.push({ ...it, due, paid, overdue: !paid && !!due && due < today });
    } else later.push(it);
  }
  rows.sort((a, b) => Number(!!a.paid) - Number(!!b.paid) || (a.due ?? "9999").localeCompare(b.due ?? "9999") || b.amount - a.amount);
  later.sort((a, b) => (a.next_due ?? "9999").localeCompare(b.next_due ?? "9999"));
  return { rows, later };
}

/** Income kinds that are new money for the family (not moves between our own accounts). */
export const COUNTS_AS_INCOME = new Set(["income", "interest", "refund", "other"]);

export function monthTotals(p: { rows: ChecklistRow[]; receipts: Receipt[]; spent: { amount: number; currency: string }[] }) {
  const inr = <T extends { currency: string }>(x: T) => x.currency === "INR";
  const personal = p.rows.filter((r) => r.personal && inr(r));
  const fixedDue = personal.reduce((s, r) => s + (r.paid ? Number(r.paid.amount) : r.amount), 0);
  const fixedPaid = personal.reduce((s, r) => s + (r.paid ? Number(r.paid.amount) : 0), 0);
  const fixedLeft = fixedDue - fixedPaid;
  const received = p.receipts.filter((r) => inr(r) && COUNTS_AS_INCOME.has(r.kind)).reduce((s, r) => s + Number(r.amount), 0);
  const variable = p.spent.filter(inr).reduce((s, e) => s + Number(e.amount), 0);
  const out = fixedPaid + variable;
  return { fixedDue, fixedPaid, fixedLeft, paidCount: personal.filter((r) => r.paid).length, dueCount: personal.length, received, variable, out, left: received - out };
}
