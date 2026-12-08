import { Suspense } from "react";
import { Loading } from "@/components/Loading";
import { PageHeader, Section, Empty } from "@/components/ui/Page";
import { Bar } from "@/components/ui/Ring";
import { Submit } from "@/components/ui/Submit";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { db, moneyMonth, myOpenTasks } from "@/lib/life/data";
import { money, dayLabel, ymdIST } from "@/lib/life/format";
import { fmtDay } from "@/lib/time";
import Link from "next/link";
import { addInvestment, addMoneyGoal, addRecurring, captureExpense, removeRecurring } from "../life-actions";
import { payFixed, receiveIncome, removeIncome, unpayFixed } from "./actions";

const OWNER = { nitya: "You", partner: "Aishu", joint: "Joint" } as Record<string, string>;
const KIND: Record<string, string> = { income: "New income", transfer: "Between our accounts", reimbursement: "Repaid by a business", refund: "Refund", interest: "Interest", other: "Other" };
const CATEGORIES = ["Groceries", "Eating out", "Home", "Kids", "Health", "Travel", "Shopping", "Bills", "Transport", "Gifts", "Other"];

async function MoneyContent() {
  const d = await db();
  const [m, tasks, { count: toReview }] = await Promise.all([moneyMonth(d), myOpenTasks(d), d.from("statement_lines").select("id", { count: "exact", head: true }).eq("status", "pending")]);
  const incomeWork = tasks.filter((t) => t.income_estimate || (t.category ?? "").toLowerCase() === "growth").slice(0, 8);
  const acct = Object.fromEntries(m.accounts.map((a) => [a.key, a.name.replace(/ account$/, "")]));
  const accountSelect = (name: string, value?: string | null, label = "From which account") => (
    <select name={name} className="field" aria-label={label} defaultValue={value ?? ""}>
      <option value="">Account?</option>
      {m.accounts.map((a) => (
        <option key={a.key} value={a.key}>
          {a.name}
        </option>
      ))}
    </select>
  );
  const maxCat = Math.max(1, ...m.byCategory.map(([, v]) => v));

  return (
    <>
      <PageHeader
        title="Money"
        sub={`You and your wife · ${dayLabel(ymdIST(), { month: "long", year: "numeric" })}`}
        right={
          <OpenMartha className="btn-quiet" send prompt="How are we doing with money this month? Anything I should change?">
            Ask Martha
          </OpenMartha>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ["Received", m.received, "", "Income that actually landed this month"],
          ["Fixed paid", m.fixedPaid, "", `${m.paidCount} of ${m.dueCount} ticked · ${money(m.fixedLeft, "INR", true)} still to pay`],
          ["Other spending", m.variable, "", "Logged or booked from statements"],
          ["Left", m.left, m.left < 0 ? "text-bad" : "text-good", "Received minus what's gone out"],
        ].map(([k, v, c, sub]) => (
          <div key={k as string} className="card">
            <p className="label">{k}</p>
            <p className={`big mt-1 text-2xl md:text-3xl ${c}`}>{money(v as number, "INR", true)}</p>
            <p className="mt-1 text-[11px] text-muted">{sub}</p>
          </div>
        ))}
      </div>

      <Link href="/money/audit" className="card mb-4 flex items-center justify-between gap-3 hover:bg-hover">
        <span>
          <span className="block text-sm font-medium">Weekly statement audit</span>
          <span className="block text-xs text-muted">
            {toReview ? `${toReview} transaction${toReview === 1 ? "" : "s"} waiting for you to approve` : "Upload this week's statements and Martha books every line for you to approve."}
          </span>
        </span>
        <span className="text-xs text-muted">Open →</span>
      </Link>

      <div className="grid gap-4 lg:grid-cols-3">
        <Section title="Log an expense">
          <form action={captureExpense} className="grid grid-cols-2 gap-2">
            <input name="amount" inputMode="decimal" required placeholder="Amount (₹)" className="field col-span-2" aria-label="Amount" />
            <input name="merchant" placeholder="Where" className="field" aria-label="Where" />
            <select name="category" className="field" aria-label="Category">
              {CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <select name="paid_by" className="field" aria-label="Paid by">
              <option value="nitya">Paid by you</option>
              <option value="partner">Paid by Aishu</option>
              <option value="joint">Joint</option>
            </select>
            {accountSelect("account")}
            <div className="col-span-2">
              <Submit>Log</Submit>
            </div>
          </form>
        </Section>

        <Section title="Where it went this month">
          {m.byCategory.length ? (
            <ul className="space-y-2.5">
              {m.byCategory.map(([cat, v]) => (
                <li key={cat}>
                  <div className="flex justify-between text-sm">
                    <span>{cat}</span>
                    <span className="tabular-nums text-muted">{money(v)}</span>
                  </div>
                  <Bar value={(v / maxCat) * 100} color="var(--team)" className="mt-1" />
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No spending logged this month.</Empty>
          )}
        </Section>

        <Section title="Work that raises income">
          {incomeWork.length ? (
            <ul>
              {incomeWork.map((t) => (
                <li key={t.id} className="row">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{t.title}</span>
                    <span className="block text-[11px] text-muted">{t.business?.name}</span>
                  </span>
                  <span className="text-xs tabular-nums text-good">{t.income_estimate ? money(t.income_estimate, "INR", true) : "Growth"}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Growth tasks from ClickUp and anything Martha tags as income work show up here, and get early-week slots in your plan.</Empty>
          )}
        </Section>

        <Section title={`Fixed costs · ${dayLabel(m.today, { month: "long" })}`} className="lg:col-span-2">
          <p className="mb-2 text-xs text-muted">Nothing counts as spent until you tick it. Tick when it has actually gone out.</p>
          {m.checklist.length ? (
            <ul className="grid gap-x-6 md:grid-cols-2">
              {m.checklist.map((r) => (
                <li key={r.id} className="row">
                  {r.paid ? (
                    <form action={unpayFixed.bind(null, r.paid.id)}>
                      <button aria-label={`Mark ${r.name} as not paid`} title="Undo" className="grid h-5 w-5 place-items-center rounded border border-good bg-good text-[11px] text-white">
                        ✓
                      </button>
                    </form>
                  ) : (
                    <form action={payFixed.bind(null, r.id)}>
                      <button aria-label={`Mark ${r.name} as paid`} title="Mark paid" className="h-5 w-5 rounded border border-line hover:border-good" />
                    </form>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-sm ${r.paid ? "text-muted line-through" : ""}`}>{r.name}</span>
                    <span className={`block text-[11px] ${r.overdue ? "text-bad" : "text-muted"}`}>
                      {r.paid
                        ? [`Paid ${fmtDay(r.paid.paid_on)}`, r.paid.account ? `from ${acct[r.paid.account] ?? r.paid.account}` : null, r.paid.source === "statement" ? "from statement" : null].filter(Boolean).join(" · ")
                        : [r.due ? `${r.overdue ? "was due" : "due"} ${fmtDay(r.due)}` : null, r.cadence !== "monthly" ? r.cadence : null, r.account ? acct[r.account] : null, !r.personal ? "not a personal cost" : null].filter(Boolean).join(" · ")}
                    </span>
                    {!r.paid && (
                      <details className="text-[11px] text-muted">
                        <summary className="cursor-pointer">Paid a different amount?</summary>
                        <form action={payFixed.bind(null, r.id)} className="mt-1 grid grid-cols-2 gap-1.5">
                          <input name="amount" inputMode="decimal" defaultValue={r.amount} className="field" aria-label="Amount paid" />
                          <input name="paid_on" type="date" defaultValue={m.today} className="field" aria-label="Paid on" />
                          {accountSelect("account", r.account)}
                          <Submit className="btn-quiet">Mark paid</Submit>
                        </form>
                      </details>
                    )}
                  </span>
                  <span className={`text-sm tabular-nums ${r.paid ? "text-muted" : ""}`}>{money(r.paid ? Number(r.paid.amount) : r.amount, r.currency)}</span>
                  <form action={removeRecurring.bind(null, r.id)}>
                    <button aria-label={`Stop tracking ${r.name}`} title="Stop tracking" className="text-xs text-faint hover:text-bad">
                      ✕
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>List EMIs, staff, school fees, insurance, SIPs, subscriptions. Each month they show up here for you to tick off.</Empty>
          )}
          {!!m.later.length && (
            <div className="mt-3 border-t border-line pt-3">
              <p className="label mb-1">Coming later</p>
              <ul className="grid gap-x-6 md:grid-cols-2">
                {m.later.map((r) => (
                  <li key={r.id} className="row text-sm">
                    <span className="min-w-0 flex-1 truncate">{r.name}</span>
                    <span className="text-[11px] text-muted">{r.next_due ? fmtDay(r.next_due) : `${r.cadence}, date not set`}</span>
                    <span className="tabular-nums text-muted">{money(r.amount, r.currency)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <details className="mt-3 border-t border-line pt-3">
            <summary className="cursor-pointer text-sm text-muted">Add a fixed cost or expected income</summary>
            <form action={addRecurring} className="mt-2 grid gap-2 sm:grid-cols-3">
              <input name="name" required placeholder="Name, e.g. School fees" className="field" />
              <input name="amount" required inputMode="decimal" placeholder="Amount" className="field" />
              <select name="kind" className="field" aria-label="Type">
                <option value="expense">Fixed cost</option>
                <option value="income">Expected income</option>
              </select>
              <select name="cadence" className="field" aria-label="How often">
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="yearly">Yearly</option>
              </select>
              <input name="due_day" inputMode="numeric" placeholder="Due day (monthly)" className="field" />
              <input name="next_due" type="date" className="field" aria-label="Next due (quarterly or yearly)" />
              <input name="category" placeholder="Category" className="field" />
              <select name="owner" className="field" aria-label="Whose">
                <option value="joint">Joint</option>
                <option value="nitya">Yours</option>
                <option value="partner">Aishu&apos;s</option>
              </select>
              {accountSelect("account")}
              <select name="personal" className="field" aria-label="Personal cost?">
                <option value="yes">Our own cost</option>
                <option value="no">Passes through (e.g. Rahela&apos;s salary)</option>
              </select>
              <Submit>Add</Submit>
            </form>
          </details>
        </Section>

        <Section title="Money received">
          <form action={receiveIncome} className="grid grid-cols-2 gap-2">
            <input name="amount" required inputMode="decimal" placeholder="Amount (₹)" className="field" aria-label="Amount" />
            <input name="from_name" placeholder="From, e.g. Social Sherpa" className="field" aria-label="From" />
            {accountSelect("account", null, "Into which account")}
            <select name="kind" className="field" aria-label="What kind">
              {Object.entries(KIND).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <input name="received_on" type="date" defaultValue={m.today} className="field" aria-label="Received on" />
            <Submit>Add</Submit>
          </form>
          {m.receipts.length ? (
            <ul className="mt-3">
              {m.receipts.map((r) => (
                <li key={r.id} className="row">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{r.from_name ?? KIND[r.kind]}</span>
                    <span className="block text-[11px] text-muted">{[fmtDay(r.received_on), r.account ? `into ${acct[r.account] ?? r.account}` : null, r.kind !== "income" ? KIND[r.kind] : null].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className={`text-sm tabular-nums ${r.kind === "income" || r.kind === "interest" ? "text-good" : "text-muted"}`}>{money(r.amount, r.currency)}</span>
                  <form action={removeIncome.bind(null, r.id)}>
                    <button aria-label="Remove" className="text-xs text-faint hover:text-bad">
                      ✕
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Nothing received yet this month. Only new money (businesses paying the HUF, Aishu&apos;s business) counts as income; salaries from the HUF are moves between your own accounts.</Empty>
          )}
          {!!m.expectedIncome.length && (
            <div className="mt-3 border-t border-line pt-3">
              <p className="label mb-1">Expected, not counted</p>
              <ul>
                {m.expectedIncome.map((r) => (
                  <li key={r.id} className="row text-sm text-muted">
                    <span className="min-w-0 flex-1 truncate">{r.name}</span>
                    <span className="tabular-nums">up to {money(r.amount, r.currency)}</span>
                    <form action={removeRecurring.bind(null, r.id)}>
                      <button aria-label={`Remove ${r.name}`} className="text-xs text-faint hover:text-bad">
                        ✕
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Section>

        <Section title="How money flows" className="lg:col-span-3">
          <ul className="grid gap-3 md:grid-cols-4">
            {m.accounts.map((a) => (
              <li key={a.key} className="rounded-lg border border-line p-3">
                <p className="text-sm font-medium">{a.name}</p>
                {a.bank && <p className="text-[11px] text-muted">{a.bank}</p>}
                <p className="mt-1 text-xs text-muted">{a.role}</p>
              </li>
            ))}
          </ul>
        </Section>

        <Section title={`Investments · ${money(m.invested, "INR", true)}`} className="lg:col-span-2">
          {m.investments.length ? (
            <ul className="grid gap-x-6 md:grid-cols-2">
              {m.investments.map((i) => (
                <li key={i.id} className="row">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{i.name}</span>
                    <span className="block text-[11px] text-muted">{[i.kind.replace("_", " "), i.institution, OWNER[i.owner], i.monthly_contribution ? `+${money(Number(i.monthly_contribution), i.currency)}/mo` : null].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className="text-sm tabular-nums">{money(Number(i.value), i.currency, true)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No investments recorded yet.</Empty>
          )}
          <details className="mt-3 border-t border-line pt-3">
            <summary className="cursor-pointer text-sm text-muted">Add an investment</summary>
            <form action={addInvestment} className="mt-2 grid gap-2 sm:grid-cols-3">
              <input name="name" required placeholder="e.g. Nifty index SIP" className="field" />
              <input name="value" required inputMode="decimal" placeholder="Current value" className="field" />
              <select name="kind" className="field" aria-label="Kind">
                {["mutual_fund", "equity", "fixed_income", "retirement", "real_estate", "gold", "cash", "crypto", "other"].map((k) => (
                  <option key={k} value={k}>
                    {k.replace("_", " ")}
                  </option>
                ))}
              </select>
              <input name="institution" placeholder="Where (platform)" className="field" />
              <input name="monthly_contribution" inputMode="decimal" placeholder="Monthly SIP" className="field" />
              <select name="owner" className="field" aria-label="Whose">
                <option value="joint">Joint</option>
                <option value="nitya">Yours</option>
                <option value="partner">Aishu&apos;s</option>
              </select>
              <Submit>Add</Submit>
            </form>
          </details>
        </Section>

        <Section title="Savings goals">
          {m.goals.length ? (
            <ul className="space-y-3">
              {m.goals.map((g) => (
                <li key={g.id}>
                  <div className="flex justify-between text-sm">
                    <span>{g.name}</span>
                    <span className="tabular-nums text-muted">
                      {money(Number(g.saved), g.currency, true)} / {money(Number(g.target), g.currency, true)}
                    </span>
                  </div>
                  <Bar value={(Number(g.saved) / Math.max(1, Number(g.target))) * 100} color="var(--goal)" className="mt-1" />
                  {g.target_date && <p className="mt-0.5 text-[11px] text-muted">by {fmtDay(g.target_date)}</p>}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>A home, school fund, emergency fund…</Empty>
          )}
          <details className="mt-3 border-t border-line pt-3">
            <summary className="cursor-pointer text-sm text-muted">Add a goal</summary>
            <form action={addMoneyGoal} className="mt-2 grid gap-2">
              <input name="name" required placeholder="Goal" className="field" />
              <div className="grid grid-cols-2 gap-2">
                <input name="target" required inputMode="decimal" placeholder="Target" className="field" />
                <input name="saved" inputMode="decimal" placeholder="Saved so far" className="field" />
              </div>
              <input name="target_date" type="date" className="field" aria-label="Target date" />
              <Submit>Add goal</Submit>
            </form>
          </details>
        </Section>

        <Section title="Recent spending" className="lg:col-span-3">
          {m.spent.length ? (
            <ul className="grid gap-x-6 md:grid-cols-2">
              {m.spent.slice(0, 16).map((e) => (
                <li key={e.id} className="row text-sm">
                  <span className="w-20 shrink-0 text-[11px] text-muted">{fmtDay(e.spent_at)}</span>
                  <span className="min-w-0 flex-1 truncate">
                    {e.merchant ?? e.category ?? "Expense"} <span className="text-[11px] text-muted">{OWNER[e.paid_by] ?? ""}</span>
                  </span>
                  <span className="tabular-nums">{money(Number(e.amount), e.currency)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Nothing yet this month.</Empty>
          )}
        </Section>
      </div>
    </>
  );
}

export default function MoneyPage() {
  return (
    <Suspense fallback={<Loading />}>
      <MoneyContent />
    </Suspense>
  );
}
