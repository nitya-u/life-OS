import { Suspense } from "react";
import { Loading } from "@/components/Loading";
import { PageHeader, Section, Empty } from "@/components/ui/Page";
import { Bar } from "@/components/ui/Ring";
import { Submit } from "@/components/ui/Submit";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { db, moneyMonth, myOpenTasks } from "@/lib/life/data";
import { money, dayLabel, ymdIST } from "@/lib/life/format";
import { fmtDay } from "@/lib/time";
import { addInvestment, addMoneyGoal, addRecurring, captureExpense, removeRecurring } from "../life-actions";

const OWNER = { nitya: "You", partner: "Wife", joint: "Joint" } as Record<string, string>;
const CATEGORIES = ["Groceries", "Eating out", "Home", "Kids", "Health", "Travel", "Shopping", "Bills", "Transport", "Gifts", "Other"];

async function MoneyContent() {
  const d = await db();
  const [m, tasks] = await Promise.all([moneyMonth(d), myOpenTasks(d)]);
  const incomeWork = tasks.filter((t) => t.income_estimate || (t.category ?? "").toLowerCase() === "growth").slice(0, 8);
  const fixedItems = m.recurring.filter((r) => r.kind === "expense");
  const incomeItems = m.recurring.filter((r) => r.kind === "income");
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
          ["Monthly income", m.income, ""],
          ["Fixed costs", m.fixed, ""],
          ["Spent this month", m.variable, ""],
          ["Left to invest", m.left, m.left < 0 ? "text-bad" : "text-good"],
        ].map(([k, v, c]) => (
          <div key={k as string} className="card">
            <p className="label">{k}</p>
            <p className={`big mt-1 text-2xl md:text-3xl ${c}`}>{money(v as number, "INR", true)}</p>
          </div>
        ))}
      </div>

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
              <option value="partner">Paid by wife</option>
              <option value="joint">Joint</option>
            </select>
            <select name="currency" className="field" aria-label="Currency">
              <option>INR</option>
              <option>USD</option>
            </select>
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

        <Section title="Fixed costs" className="lg:col-span-2">
          {fixedItems.length ? (
            <ul className="grid gap-x-6 md:grid-cols-2">
              {fixedItems.map((r) => (
                <li key={r.id} className="row">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{r.name}</span>
                    <span className="block text-[11px] text-muted">{[r.category, r.cadence, OWNER[r.owner], r.next_due ? `next ${fmtDay(r.next_due)}` : null].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className="text-sm tabular-nums">{money(Number(r.amount), r.currency)}</span>
                  <form action={removeRecurring.bind(null, r.id)}>
                    <button aria-label={`Remove ${r.name}`} className="text-xs text-faint hover:text-bad">
                      ✕
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>List rent or EMIs, staff, school fees, insurance, subscriptions. Martha will spot new ones from your statements once a bank is connected.</Empty>
          )}
          <details className="mt-3 border-t border-line pt-3">
            <summary className="cursor-pointer text-sm text-muted">Add fixed cost or income</summary>
            <form action={addRecurring} className="mt-2 grid gap-2 sm:grid-cols-3">
              <input name="name" required placeholder="Name, e.g. Rent" className="field" />
              <input name="amount" required inputMode="decimal" placeholder="Amount" className="field" />
              <select name="kind" className="field" aria-label="Type">
                <option value="expense">Fixed cost</option>
                <option value="income">Income</option>
              </select>
              <select name="cadence" className="field" aria-label="How often">
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="yearly">Yearly</option>
                <option value="weekly">Weekly</option>
              </select>
              <input name="category" placeholder="Category" className="field" />
              <select name="owner" className="field" aria-label="Whose">
                <option value="joint">Joint</option>
                <option value="nitya">Yours</option>
                <option value="partner">Wife&apos;s</option>
              </select>
              <input name="next_due" type="date" className="field" aria-label="Next due" />
              <select name="currency" className="field" aria-label="Currency">
                <option>INR</option>
                <option>USD</option>
              </select>
              <Submit>Add</Submit>
            </form>
          </details>
        </Section>

        <Section title="Income">
          {incomeItems.length ? (
            <ul>
              {incomeItems.map((r) => (
                <li key={r.id} className="row">
                  <span className="min-w-0 flex-1 truncate text-sm">{r.name}</span>
                  <span className="text-[11px] text-muted">{OWNER[r.owner]}</span>
                  <span className="text-sm tabular-nums">{money(Number(r.amount), r.currency)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Add what reaches your personal accounts each month: salary or drawings from each business, rent, interest.</Empty>
          )}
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
                <option value="partner">Wife&apos;s</option>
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
