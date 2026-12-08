import { Suspense } from "react";
import Link from "next/link";
import { Loading } from "@/components/Loading";
import { PageHeader, Section, Empty } from "@/components/ui/Page";
import { Submit } from "@/components/ui/Submit";
import { StatementUpload } from "@/components/money/StatementUpload";
import { db } from "@/lib/life/data";
import { money } from "@/lib/life/format";
import { fmtDay } from "@/lib/time";
import { bookAllSuggested, bookStatementLine, ignoreStatementLine, retryStatement, uploadStatement } from "../actions";

const BOOK_AS: Record<string, string> = {
  expense: "Spending",
  fixed: "Fixed cost paid",
  income: "New income",
  transfer: "Between our accounts",
  reimbursement: "Not personal (Rahela / repaid)",
  ignore: "Ignore",
};

type Line = { id: string; import_id: string; account: string | null; txn_date: string; description: string; amount: number; direction: string; book_as: string; category: string | null; recurring_id: string | null; counterparty: string | null; reason: string | null };

async function AuditContent() {
  const d = await db();
  const [{ data: accounts }, { data: imports }, { data: lines }, { data: fixed }, { data: booked }] = await Promise.all([
    d.from("money_accounts").select("key, name").eq("active", true).order("sort"),
    d.from("statement_imports").select("id, account, file_name, status, summary, error, period_start, period_end, created_at").order("created_at", { ascending: false }).limit(12),
    d.from("statement_lines").select("id, import_id, account, txn_date, description, amount, direction, book_as, category, recurring_id, counterparty, reason").eq("status", "pending").order("txn_date"),
    d.from("recurring_items").select("id, name").eq("active", true).eq("kind", "expense").order("name"),
    d.from("statement_lines").select("id, txn_date, description, amount, direction, book_as, status").neq("status", "pending").order("txn_date", { ascending: false }).limit(20),
  ]);
  const acct = Object.fromEntries((accounts ?? []).map((a) => [a.key, a.name]));
  const fixedName = Object.fromEntries((fixed ?? []).map((f) => [f.id, f.name]));
  const byImport = new Map<string, Line[]>();
  for (const l of (lines ?? []) as Line[]) byImport.set(l.import_id, [...(byImport.get(l.import_id) ?? []), l]);
  const open = (imports ?? []).filter((i) => i.status !== "done" || byImport.has(i.id));

  return (
    <>
      <PageHeader title="Statement audit" sub="Once a week: upload each account's statement, check Martha's suggestions, approve." right={<Link href="/money" className="btn-quiet">← Money</Link>} />
      <div className="grid gap-4">
        <Section title="Upload a statement">
          <StatementUpload action={uploadStatement} accounts={accounts ?? []} />
          <p className="mt-2 text-xs text-muted">PDF or CSV from your bank, any date range. Lines already seen in an earlier upload are skipped, so overlapping weeks are fine.</p>
        </Section>

        {open.map((imp) => {
          const ls = byImport.get(imp.id) ?? [];
          return (
            <Section
              key={imp.id}
              title={`${acct[imp.account ?? ""] ?? "Statement"}${imp.period_start ? ` · ${fmtDay(imp.period_start)} to ${fmtDay(imp.period_end ?? imp.period_start)}` : ""}`}
              right={
                ls.length ? (
                  <form action={bookAllSuggested.bind(null, imp.id)}>
                    <Submit className="btn-quiet" pending="Booking…">
                      Approve all {ls.length}
                    </Submit>
                  </form>
                ) : null
              }
            >
              {imp.status === "reading" && <p className="text-sm text-muted">Martha is reading {imp.file_name ?? "this statement"}… refresh in a minute.</p>}
              {imp.status === "failed" && (
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="text-bad">Couldn&apos;t read {imp.file_name}: {imp.error}</span>
                  <form action={retryStatement.bind(null, imp.id)}>
                    <Submit className="btn-quiet">Try again</Submit>
                  </form>
                </div>
              )}
              {imp.summary && <p className="mb-2 text-sm text-muted">{imp.summary}</p>}
              {ls.length ? (
                <ul className="divide-y divide-line">
                  {ls.map((l) => (
                    <li key={l.id} className="py-2">
                      <div className="flex items-baseline gap-3">
                        <span className="w-16 shrink-0 text-[11px] text-muted">{fmtDay(l.txn_date)}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm">{l.counterparty ?? l.description}</span>
                          <span className="block truncate text-[11px] text-muted">
                            {BOOK_AS[l.book_as]}
                            {l.book_as === "fixed" && l.recurring_id ? `: ${fixedName[l.recurring_id] ?? ""}` : ""}
                            {l.category && l.book_as === "expense" ? ` · ${l.category}` : ""}
                            {l.reason ? ` · ${l.reason}` : ""}
                          </span>
                        </span>
                        <span className={`text-sm tabular-nums ${l.direction === "credit" ? "text-good" : ""}`}>
                          {l.direction === "credit" ? "+" : "−"}
                          {money(Number(l.amount))}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-[76px]">
                        <form action={bookStatementLine.bind(null, l.id)} className="flex flex-wrap items-center gap-1.5">
                          <select name="book_as" defaultValue={l.book_as} className="field w-auto py-1 text-xs" aria-label="Book as">
                            {Object.entries(BOOK_AS)
                              .filter(([k]) => k !== "ignore" && !(l.direction === "credit" && (k === "expense" || k === "fixed")))
                              .map(([k, v]) => (
                                <option key={k} value={k}>
                                  {v}
                                </option>
                              ))}
                          </select>
                          {l.direction === "debit" && (
                            <>
                              <input name="category" defaultValue={l.category ?? ""} placeholder="Category" className="field w-28 py-1 text-xs" aria-label="Category" />
                              <select name="recurring_id" defaultValue={l.recurring_id ?? ""} className="field w-auto py-1 text-xs" aria-label="Which fixed cost">
                                <option value="">Fixed cost?</option>
                                {(fixed ?? []).map((f) => (
                                  <option key={f.id} value={f.id}>
                                    {f.name}
                                  </option>
                                ))}
                              </select>
                            </>
                          )}
                          <Submit className="btn-quiet py-1 text-xs" pending="…">
                            Approve
                          </Submit>
                        </form>
                        <form action={ignoreStatementLine.bind(null, l.id)}>
                          <button className="text-xs text-muted hover:text-ink">Ignore</button>
                        </form>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : imp.status === "review" ? (
                <Empty>All lines in this statement are booked.</Empty>
              ) : null}
            </Section>
          );
        })}

        <Section title="Recently booked">
          {booked?.length ? (
            <ul className="divide-y divide-line">
              {booked.map((l) => (
                <li key={l.id} className="flex items-baseline gap-3 py-1.5 text-sm">
                  <span className="w-16 shrink-0 text-[11px] text-muted">{fmtDay(l.txn_date)}</span>
                  <span className="min-w-0 flex-1 truncate">{l.description}</span>
                  <span className="text-[11px] text-muted">{l.status === "ignored" ? "Ignored" : BOOK_AS[l.book_as]}</span>
                  <span className="tabular-nums text-muted">
                    {l.direction === "credit" ? "+" : "−"}
                    {money(Number(l.amount))}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Nothing booked from statements yet.</Empty>
          )}
        </Section>
      </div>
    </>
  );
}

export default function AuditPage() {
  return (
    <Suspense fallback={<Loading />}>
      <AuditContent />
    </Suspense>
  );
}
