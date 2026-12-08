import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ymdIST } from "@/lib/life/format";
import { nextDueAfterPayment, paymentPeriod } from "./ledger";

/** Shared by the Money page, Martha's tools and the statement audit, so they book the same way. */

export type PaidBy = "nitya" | "partner" | "joint";
const PAID_BY: Record<string, PaidBy> = { nitya: "nitya", aishu: "partner", joint: "joint", huf: "joint" };
export const paidByForAccount = (account: string | null | undefined): PaidBy => PAID_BY[account ?? ""] ?? "nitya";

export async function markFixedPaid(
  db: SupabaseClient,
  recurringId: string,
  o: { amount?: number | null; paidOn?: string | null; account?: string | null; source?: "manual" | "chat" | "statement"; notes?: string | null } = {},
) {
  const { data: item, error: e1 } = await db.from("recurring_items").select("id, name, amount, currency, cadence, next_due, account").eq("id", recurringId).single();
  if (e1 || !item) throw new Error("I couldn't find that fixed cost.");
  const paidOn = o.paidOn ?? ymdIST();
  const period = paymentPeriod(item, paidOn);
  const { data, error } = await db
    .from("fixed_payments")
    .upsert(
      {
        recurring_id: item.id,
        period,
        amount: o.amount ?? Number(item.amount),
        currency: item.currency,
        paid_on: paidOn,
        account: o.account ?? item.account,
        source: o.source ?? "manual",
        notes: o.notes ?? null,
        prev_next_due: item.next_due,
      },
      { onConflict: "recurring_id,period" },
    )
    .select("id")
    .single();
  if (error) throw error;
  const next = nextDueAfterPayment(item, paidOn);
  if (next !== item.next_due) await db.from("recurring_items").update({ next_due: next }).eq("id", item.id);
  return { id: data.id as string, name: item.name as string, period, next_due: next };
}

export async function undoFixedPaid(db: SupabaseClient, paymentId: string) {
  const { data: p } = await db.from("fixed_payments").select("id, recurring_id, prev_next_due, recurring_items(cadence)").eq("id", paymentId).maybeSingle();
  if (!p) return;
  await db.from("fixed_payments").delete().eq("id", paymentId);
  const cadence = (p.recurring_items as unknown as { cadence: string } | null)?.cadence;
  if (cadence === "quarterly" || cadence === "yearly") await db.from("recurring_items").update({ next_due: p.prev_next_due }).eq("id", p.recurring_id);
  // A statement line booked as this payment goes back to the review list.
  await db.from("statement_lines").update({ status: "pending", booked_table: null, booked_id: null }).eq("booked_table", "fixed_payments").eq("booked_id", paymentId);
}

export const INCOME_KINDS = ["income", "transfer", "reimbursement", "refund", "interest", "other"] as const;
export type IncomeKind = (typeof INCOME_KINDS)[number];

export async function logIncome(
  db: SupabaseClient,
  o: { amount: number; account?: string | null; fromName?: string | null; kind?: IncomeKind; receivedOn?: string | null; currency?: string; source?: "manual" | "chat" | "statement"; notes?: string | null; recurringId?: string | null },
) {
  const { data, error } = await db
    .from("income_receipts")
    .insert({
      amount: o.amount,
      currency: o.currency ?? "INR",
      account: o.account ?? null,
      from_name: o.fromName ?? null,
      kind: o.kind ?? "income",
      received_on: o.receivedOn ?? ymdIST(),
      source: o.source ?? "manual",
      notes: o.notes ?? null,
      recurring_id: o.recurringId ?? null,
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as string;
}
