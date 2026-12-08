import { describe, expect, it } from "vitest";
import { addMonths, checklist, dueThisMonth, monthTotals, nextDueAfterPayment, paymentPeriod, type FixedItem, type FixedPayment } from "@/lib/money/ledger";

const item = (o: Partial<FixedItem>): FixedItem => ({
  id: o.id ?? "x",
  name: o.name ?? "Thing",
  amount: o.amount ?? 1000,
  currency: "INR",
  cadence: o.cadence ?? "monthly",
  category: null,
  owner: "joint",
  account: null,
  personal: o.personal ?? true,
  next_due: o.next_due ?? null,
  due_day: o.due_day ?? null,
});
const pay = (o: Partial<FixedPayment>): FixedPayment => ({ id: "p", recurring_id: o.recurring_id ?? "x", period: o.period ?? "2026-12-01", amount: o.amount ?? 1000, currency: "INR", paid_on: o.paid_on ?? "2026-12-05", account: null, source: "manual" });

describe("money ledger", () => {
  it("adds months and clamps the day", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
    expect(addMonths("2027-03-30", 12)).toBe("2028-03-30");
  });

  it("puts monthly costs on every month and yearly ones only when due", () => {
    expect(dueThisMonth(item({ cadence: "monthly" }), "2026-12-08")).toBe(true);
    expect(dueThisMonth(item({ cadence: "yearly", next_due: "2027-03-30" }), "2026-12-08")).toBe(false);
    expect(dueThisMonth(item({ cadence: "yearly", next_due: "2026-12-20" }), "2026-12-08")).toBe(true);
    expect(dueThisMonth(item({ cadence: "yearly", next_due: "2026-11-02" }), "2026-12-08")).toBe(true); // overdue
    expect(dueThisMonth(item({ cadence: "yearly", next_due: null }), "2026-12-08")).toBe(false);
  });

  it("moves a yearly cost's due date on once it is paid", () => {
    expect(nextDueAfterPayment(item({ cadence: "yearly", next_due: "2026-12-20" }), "2026-12-18")).toBe("2027-12-20");
    expect(nextDueAfterPayment(item({ cadence: "quarterly", next_due: "2026-12-20" }), "2026-12-18")).toBe("2027-03-20");
    expect(paymentPeriod(item({ cadence: "yearly", next_due: "2026-11-02" }), "2026-12-04")).toBe("2026-11-01");
    expect(paymentPeriod(item({ cadence: "monthly" }), "2026-12-04")).toBe("2026-12-01");
  });

  it("counts nothing as spent until it is ticked", () => {
    const items = [item({ id: "emi", amount: 85403, due_day: 7 }), item({ id: "sip", amount: 50000 }), item({ id: "rahela", amount: 30000, personal: false })];
    const { rows } = checklist(items, [pay({ recurring_id: "emi", amount: 85403 })], "2026-12-08");
    const t = monthTotals({ rows, receipts: [], spent: [] });
    expect(t.fixedDue).toBe(135403); // Rahela's salary isn't a personal cost
    expect(t.fixedPaid).toBe(85403);
    expect(t.out).toBe(85403);
    expect(rows[rows.length - 1].id).toBe("emi"); // paid ones sink to the bottom
  });

  it("keeps a yearly cost ticked this month after its due date moved on", () => {
    const ins = item({ id: "ins", cadence: "yearly", next_due: "2027-12-20", amount: 3919 });
    const { rows, later } = checklist([ins], [pay({ recurring_id: "ins", amount: 3919, period: "2026-12-01" })], "2026-12-08");
    expect(rows).toHaveLength(1);
    expect(later).toHaveLength(0);
  });

  it("counts only income that actually landed, not moves between our accounts", () => {
    const t = monthTotals({
      rows: [],
      receipts: [
        { id: "1", amount: 50000, currency: "INR", kind: "income", account: "huf", received_on: "2026-12-02", from_name: "Social Sherpa" },
        { id: "2", amount: 100000, currency: "INR", kind: "transfer", account: "nitya", received_on: "2026-12-03", from_name: "HUF salary" },
        { id: "3", amount: 30000, currency: "INR", kind: "reimbursement", account: "huf", received_on: "2026-12-03", from_name: "Rahela share" },
      ],
      spent: [{ amount: 2000, currency: "INR" }],
    });
    expect(t.received).toBe(50000);
    expect(t.left).toBe(48000);
  });
});
