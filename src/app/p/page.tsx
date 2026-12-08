import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Loading } from "@/components/Loading";
import { PageHeader, Section, Empty } from "@/components/ui/Page";
import { Submit } from "@/components/ui/Submit";
import { currentPartner, serverClient } from "@/lib/supabase/server";
import { moneyMonth } from "@/lib/life/data";
import { greeting, money, ymdIST, dayLabel } from "@/lib/life/format";
import { addSharedRecord, leaveForNitya, logMyExpense } from "./actions";

const CATS = ["Groceries", "Eating out", "Home", "Kids", "Health", "Travel", "Shopping", "Bills", "Transport", "Gifts", "Other"];
const STATUS: Record<string, string> = { new: "Waiting for Nitya", accepted: "Nitya's on it", done: "Done", declined: "Not this time" };

async function PartnerHome() {
  const p = await currentPartner();
  if (!p) redirect("/login");
  const d = await serverClient();
  const [cash, { data: requests }, { data: records }] = await Promise.all([
    moneyMonth(d),
    d.from("partner_requests").select("id, body, kind, status, due_on, response, created_at").order("created_at", { ascending: false }).limit(12),
    d.from("life_admin").select("id, title, category, provider, renews_on, notes").order("renews_on", { ascending: true, nullsFirst: false }),
  ]);
  const first = p.member.name.split(" ")[0];
  const top = cash.byCategory.slice(0, 5);
  const max = Math.max(1, ...top.map(([, v]) => v));

  return (
    <>
      <PageHeader title={`${greeting()}, ${first}`} sub={dayLabel(ymdIST())} />
      <div className="grid gap-4 md:grid-cols-2">
        <Section title="Leave something for Nitya" className="md:col-span-2">
          <form action={leaveForNitya} className="grid gap-2">
            <textarea name="body" required rows={3} placeholder="e.g. Please call the school about Friday's pickup" className="field" />
            <div className="flex flex-wrap items-center gap-2">
              <select name="kind" className="field w-auto" defaultValue="task">
                <option value="task">Task</option>
                <option value="question">Question</option>
                <option value="plan">Plan</option>
                <option value="note">Note</option>
              </select>
              <label className="flex items-center gap-2 text-xs text-muted">
                By
                <input name="due_on" type="date" className="field w-auto" />
              </label>
              <span className="flex-1" />
              <Submit>Send to Nitya</Submit>
            </div>
          </form>
          {!!requests?.length && (
            <ul className="mt-4 divide-y divide-line">
              {requests.map((r) => (
                <li key={r.id} className="py-2.5">
                  <p className="text-sm">{r.body}</p>
                  <p className="text-xs text-muted">
                    {STATUS[r.status] ?? r.status}
                    {r.due_on ? ` · by ${r.due_on}` : ""}
                  </p>
                  {r.response && <p className="mt-1 text-sm text-muted">“{r.response}”</p>}
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Log an expense">
          <form action={logMyExpense} className="grid gap-2">
            <div className="flex gap-2">
              <select name="currency" className="field w-24" defaultValue="INR" aria-label="Currency">
                <option>INR</option>
                <option>USD</option>
              </select>
              <input name="amount" required inputMode="decimal" placeholder="Amount" className="field big flex-1" />
            </div>
            <input name="merchant" placeholder="Where / what" className="field" />
            <select name="category" className="field" defaultValue="Groceries">
              {CATS.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-sm text-muted">
                <input type="checkbox" name="paid_by" value="joint" /> From the joint account
              </label>
              <Submit>Log</Submit>
            </div>
          </form>
        </Section>

        <Section title="Household spending this month">
          <p className="big text-3xl">{money(cash.variable)}</p>
          <p className="text-xs text-muted">
            plus {money(cash.fixedPaid)} of fixed costs paid so far ({cash.paidCount} of {cash.dueCount}){cash.received ? ` · ${money(cash.left)} left of ${money(cash.received)} received` : ""}
          </p>
          <ul className="mt-3 space-y-1.5">
            {top.map(([c, v]) => (
              <li key={c} className="text-sm">
                <div className="flex justify-between">
                  <span>{c}</span>
                  <span className="text-muted">{money(v)}</span>
                </div>
                <div className="mt-0.5 h-1 rounded-full bg-hover">
                  <div className="h-1 rounded-full bg-family" style={{ width: `${(v / max) * 100}%` }} />
                </div>
              </li>
            ))}
            {!top.length && <Empty>No expenses logged yet this month.</Empty>}
          </ul>
        </Section>

        <Section title="Shared money">
          {cash.recurring.length || cash.investments.length || cash.goals.length ? (
            <ul className="divide-y divide-line text-sm">
              {cash.checklist.map((r) => (
                <li key={r.id} className="flex justify-between py-1.5">
                  <span>
                    {r.paid ? "✓ " : ""}
                    {r.name} <span className="text-xs text-faint">{r.paid ? "paid" : r.cadence}</span>
                  </span>
                  <span className="text-muted">{money(r.paid ? Number(r.paid.amount) : r.amount, r.currency)}</span>
                </li>
              ))}
              {cash.investments.map((i) => (
                <li key={i.id} className="flex justify-between py-1.5">
                  <span>
                    {i.name} <span className="text-xs text-faint">{i.institution ?? i.kind}</span>
                  </span>
                  <span className="text-muted">{money(Number(i.value), i.currency)}</span>
                </li>
              ))}
              {cash.goals.map((g) => (
                <li key={g.id} className="flex justify-between py-1.5">
                  <span>
                    {g.name} <span className="text-xs text-faint">goal</span>
                  </span>
                  <span className="text-muted">
                    {money(Number(g.saved ?? 0), g.currency)} / {money(Number(g.target), g.currency)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Nothing shared yet. Joint bills, savings and goals show up here.</Empty>
          )}
        </Section>

        <Section title="Household records">
          {records?.length ? (
            <ul className="divide-y divide-line text-sm">
              {records.map((r) => (
                <li key={r.id} className="py-1.5">
                  <p>
                    {r.title} <span className="text-xs text-faint">{r.provider ?? r.category}</span>
                  </p>
                  {(r.renews_on || r.notes) && (
                    <p className="text-xs text-muted">
                      {r.renews_on ? `Renews ${r.renews_on}` : ""}
                      {r.renews_on && r.notes ? " · " : ""}
                      {r.notes}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Home insurance, car, school fees and renewals you both need to see.</Empty>
          )}
          <details className="mt-3">
            <summary className="cursor-pointer text-sm text-muted hover:text-ink">Add a record</summary>
            <form action={addSharedRecord} className="mt-2 grid gap-2">
              <input name="title" required placeholder="e.g. Home insurance" className="field" />
              <div className="grid grid-cols-2 gap-2">
                <select name="category" className="field" defaultValue="home">
                  {["home", "insurance", "vehicle", "health", "subscription", "tax", "legal", "other"].map((c) => (
                    <option key={c} value={c}>
                      {c[0].toUpperCase() + c.slice(1)}
                    </option>
                  ))}
                </select>
                <input name="renews_on" type="date" className="field" aria-label="Renews on" />
              </div>
              <input name="provider" placeholder="Provider" className="field" />
              <input name="notes" placeholder="Notes (no policy or account numbers; those go in Nitya's Documents)" className="field" />
              <Submit>Save</Submit>
            </form>
          </details>
        </Section>
      </div>
    </>
  );
}

export default function PartnerPage() {
  return (
    <Suspense fallback={<Loading />}>
      <PartnerHome />
    </Suspense>
  );
}
