import "server-only";
import { z } from "zod";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { claude, FALLBACK } from "@/lib/brain/claude";
import { env } from "@/lib/env";
import { redactSensitive } from "@/lib/redact";
import { addDays, istInstant, ymdIST } from "@/lib/life/format";
import { logIncome, markFixedPaid, paidByForAccount } from "./book";

/**
 * Weekly statement audit: Martha reads a bank statement, suggests how to book each line,
 * and Nitya approves. Nothing is booked until he does.
 */

const Line = z.object({
  date: z.string().describe("Transaction date, YYYY-MM-DD"),
  description: z.string().describe("The statement's narration, shortened to what identifies it. Leave out account or card numbers."),
  amount: z.number().describe("Positive amount in rupees"),
  direction: z.enum(["debit", "credit"]),
  book_as: z
    .enum(["expense", "fixed", "income", "transfer", "reimbursement", "ignore"])
    .describe(
      "expense: personal or household spending. fixed: payment of one of the listed fixed costs (set fixed_item_id). income: new money into the family (a business paying the HUF, Aishu's business paying her). transfer: money moving between the family's own accounts (HUF -> Nitya or Aishu salary, Aishu -> joint, HUF <-> joint), in either direction. reimbursement: a business repaying the HUF for Rahela's salary, or Rahela's salary itself, which is not a personal cost. ignore: reversals, failed transactions and zero-effect lines.",
    ),
  category: z.string().nullable().describe("For expenses: Groceries, Eating out, Home, Kids, Health, Travel, Shopping, Bills, Transport, Gifts, Fuel, Other"),
  fixed_item_id: z.string().nullable().describe("id of the matching fixed cost when book_as is fixed"),
  counterparty: z.string().nullable().describe("Who the money went to or came from, in plain words"),
  reason: z.string().describe("A few words on why you chose book_as, e.g. 'Matches HDFC EMI on the 7th'"),
});
const Parsed = z.object({
  period_start: z.string().nullable(),
  period_end: z.string().nullable(),
  summary: z.string().describe("One or two plain sentences: money in, money out, anything unusual"),
  lines: z.array(Line),
});

const SYSTEM = `You are Martha, Nitya's assistant inside Haven. Nitya (he/him) has asked you to read his bank statements every week so his books match what actually happened.
How the family's money is set up:
- Four accounts: Nitya's, Aishu's (his wife), the HUF account, and a joint account.
- All of Nitya's businesses (Social Sherpa, Prospicience, Aeries Studio, Shepherd Knight, Ved Consultancy) pay the HUF. That's income.
- The HUF pays Nitya's and Aishu's salaries (transfers, not income or spending), both SIPs of ₹50,000 (a fixed cost), and Rahela's salary. Rahela is Nitya's executive assistant across the businesses; the businesses repay her share to the HUF. Rahela's salary and those repayments are reimbursement, not personal.
- Aishu may receive income from her own business directly. Whatever Aishu saves goes to the joint account; the couple's savings stay in the HUF. Those moves are transfers.
- They don't use cash, so every rupee spent shows up in a statement.
Read every transaction line. Never invent lines. Match fixed costs by amount and payee (EMIs, insurance, salaries, SIPs, subscriptions). Leave out account and card numbers.`;

export const fingerprint = (account: string | null, l: { date: string; amount: number; direction: string; description: string }) =>
  createHash("sha256").update([account ?? "", l.date, l.amount.toFixed(2), l.direction, l.description.toLowerCase().replace(/\s+/g, " ").trim()].join("|")).digest("hex");

/** Read an uploaded statement (PDF or CSV/text) and store its lines for review. */
export async function readStatement(db: SupabaseClient, importId: string) {
  const { data: imp } = await db.from("statement_imports").select("id, account, file_name, file_path").eq("id", importId).single();
  if (!imp?.file_path) throw new Error("No file for this statement.");
  try {
    const { data: file, error } = await db.storage.from("statements").download(imp.file_path);
    if (error || !file) throw error ?? new Error("Couldn't open the file.");
    const bytes = Buffer.from(await file.arrayBuffer());
    const isPdf = (imp.file_name ?? "").toLowerCase().endsWith(".pdf") || bytes.subarray(0, 4).toString() === "%PDF";
    const since = istInstant(addDays(ymdIST(), -60), "00:00");
    const [{ data: fixed }, { data: accounts }, { data: logged }, { data: got }] = await Promise.all([
      db.from("recurring_items").select("id, name, amount, cadence, account, personal, due_day, next_due").eq("active", true).eq("kind", "expense"),
      db.from("money_accounts").select("key, name, role"),
      db.from("expenses").select("spent_at, amount, merchant, account").is("business_id", null).neq("source", "statement").gte("spent_at", since),
      db.from("income_receipts").select("received_on, amount, from_name, account").neq("source", "statement").gte("received_on", since.slice(0, 10)),
    ]);
    const context = [
      `<accounts>\n${JSON.stringify(accounts ?? [])}\n</accounts>`,
      `<this_statement_account>${imp.account ?? "unknown"}</this_statement_account>`,
      `<fixed_costs>\n${JSON.stringify(fixed ?? [])}\n</fixed_costs>`,
      `<already_logged_by_hand note="If a line matches one of these (same amount, within 3 days), set book_as ignore with reason 'Already logged'">\n${JSON.stringify({ expenses: logged ?? [], income: got ?? [] })}\n</already_logged_by_hand>`,
    ].join("\n");
    const doc = isPdf
      ? { type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data: bytes.toString("base64") } }
      : { type: "text" as const, text: `<statement file="${imp.file_name ?? "statement"}">\n${bytes.toString("utf8").slice(0, 400_000)}\n</statement>` };
    const res = await claude("statement-audit").beta.messages.parse({
      model: env.claudeModel(),
      max_tokens: 32000,
      ...FALLBACK,
      output_config: { effort: "medium", format: betaZodOutputFormat(Parsed) },
      system: SYSTEM,
      messages: [{ role: "user", content: [doc, { type: "text", text: `${context}\nRead this statement and suggest how to book every line.` }] }],
    });
    const out = res.parsed_output;
    if (!out) throw new Error("Martha couldn't read this statement.");
    const fixedIds = new Set((fixed ?? []).map((f) => f.id));
    const rows = out.lines
      .filter((l) => l.amount > 0 && /^\d{4}-\d{2}-\d{2}$/.test(l.date))
      .map((l) => {
        const description = redactSensitive(l.description);
        const recurring_id = l.book_as === "fixed" && l.fixed_item_id && fixedIds.has(l.fixed_item_id) ? l.fixed_item_id : null;
        return {
          import_id: imp.id,
          account: imp.account,
          txn_date: l.date,
          description,
          amount: Math.round(l.amount * 100) / 100,
          direction: l.direction,
          book_as: l.book_as === "fixed" && !recurring_id ? "expense" : l.book_as,
          category: l.category,
          recurring_id,
          counterparty: l.counterparty,
          reason: l.reason,
          fingerprint: fingerprint(imp.account, { ...l, description }),
        };
      });
    // Lines already seen in an earlier upload (overlapping weeks) are skipped.
    if (rows.length) {
      const { error: e2 } = await db.from("statement_lines").upsert(rows, { onConflict: "fingerprint", ignoreDuplicates: true });
      if (e2) throw e2;
    }
    await db.from("statement_imports").update({ status: "review", summary: out.summary, period_start: out.period_start, period_end: out.period_end, error: null }).eq("id", imp.id);
    return { lines: rows.length, summary: out.summary };
  } catch (e) {
    await db.from("statement_imports").update({ status: "failed", error: String((e as Error).message ?? e).slice(0, 500) }).eq("id", importId);
    throw e;
  }
}

type LineRow = { id: string; account: string | null; txn_date: string; description: string; amount: number; direction: string; book_as: string; category: string | null; recurring_id: string | null; counterparty: string | null };

/** Book one reviewed line the way it's marked. Transfers and ignored lines book nothing. */
export async function bookLine(db: SupabaseClient, lineId: string, override?: { book_as?: string; category?: string | null; recurring_id?: string | null }) {
  const { data } = await db.from("statement_lines").select("id, account, txn_date, description, amount, direction, book_as, category, recurring_id, counterparty, status").eq("id", lineId).single();
  if (!data || data.status !== "pending") return null;
  const l = { ...(data as LineRow), ...Object.fromEntries(Object.entries(override ?? {}).filter(([, v]) => v !== undefined)) } as LineRow;
  const amount = Number(l.amount);
  let booked_table: string | null = null;
  let booked_id: string | null = null;
  if (l.book_as === "ignore") {
    await db.from("statement_lines").update({ status: "ignored", book_as: "ignore" }).eq("id", l.id);
    return { status: "ignored" };
  }
  if (l.book_as === "fixed" && l.recurring_id) {
    const p = await markFixedPaid(db, l.recurring_id, { amount, paidOn: l.txn_date, account: l.account, source: "statement" });
    booked_table = "fixed_payments";
    booked_id = p.id;
  } else if (l.book_as === "expense" || (l.book_as === "fixed" && !l.recurring_id)) {
    if (l.direction === "credit") throw new Error("A credit can't be booked as spending.");
    const { data: e, error } = await db
      .from("expenses")
      .insert({ amount, currency: "INR", merchant: l.counterparty ?? l.description.slice(0, 80), category: l.category ?? "Other", paid_by: paidByForAccount(l.account), account: l.account, household: true, source: "statement", spent_at: istInstant(l.txn_date, "12:00"), notes: l.description })
      .select("id")
      .single();
    if (error) throw error;
    booked_table = "expenses";
    booked_id = e.id;
  } else if (l.direction === "credit" && (l.book_as === "income" || l.book_as === "transfer" || l.book_as === "reimbursement")) {
    booked_id = await logIncome(db, { amount, account: l.account, fromName: l.counterparty ?? l.description.slice(0, 80), kind: l.book_as, receivedOn: l.txn_date, source: "statement", notes: l.description });
    booked_table = "income_receipts";
  }
  // Outgoing transfers and reimbursements move money but aren't the family's spending.
  await db.from("statement_lines").update({ status: "booked", book_as: l.book_as, category: l.category, recurring_id: l.recurring_id, booked_table, booked_id }).eq("id", l.id);
  return { status: "booked", booked_table };
}

/** Marks an import done once none of its lines are waiting. */
export async function closeImportsIfDone(db: SupabaseClient) {
  const { data } = await db.from("statement_imports").select("id, statement_lines(status)").eq("status", "review");
  for (const imp of data ?? []) {
    const lines = (imp.statement_lines ?? []) as { status: string }[];
    if (!lines.some((x) => x.status === "pending")) await db.from("statement_imports").update({ status: "done" }).eq("id", imp.id);
  }
}
