import { Suspense } from "react";
import { Loading } from "@/components/Loading";
import { serverClient } from "@/lib/supabase/server";
import { logExpense } from "../actions";
import { fmtDay } from "@/lib/time";

const money = (n: number | null, c: string) =>
  n == null ? "—" : new Intl.NumberFormat("en-IN", { style: "currency", currency: c, maximumFractionDigits: 0 }).format(n);

async function MoneyContent() {
  const db = await serverClient();
  const [{ data: snaps }, { data: expenses }, { data: businesses }] = await Promise.all([
    db.from("finance_snapshots").select("id, account_label, balance, currency, taken_at, source, businesses(name)").order("taken_at", { ascending: false }).limit(50),
    db.from("expenses").select("id, spent_at, amount, currency, merchant, businesses(name)").order("spent_at", { ascending: false }).limit(15),
    db.from("businesses").select("id, name").eq("active", true).order("name"),
  ]);
  const latest = new Map<string, NonNullable<typeof snaps>[number]>();
  for (const s of snaps ?? []) if (!latest.has(s.account_label)) latest.set(s.account_label, s);

  return (
    <>
      <h1 className="text-2xl font-semibold">Money</h1>
      <section className="card">
        <h2 className="text-sm font-semibold text-slate-500">Balances</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {[...latest.values()].map((s) => (
            <li key={s.id} className="flex justify-between">
              <span>{s.account_label}</span>
              <span className="font-medium">{money(s.balance, s.currency)}</span>
            </li>
          ))}
          {latest.size === 0 && <li className="text-slate-500">Mercury and Zoho Books balances arrive in the finance phase.</li>}
        </ul>
      </section>

      <section className="card">
        <h2 className="text-sm font-semibold text-slate-500">Quick expense</h2>
        <form action={logExpense} className="mt-2 grid grid-cols-2 gap-2 text-sm">
          <input name="amount" inputMode="decimal" placeholder="Amount" required className="rounded-lg bg-slate-100 px-3 py-2 dark:bg-slate-800" />
          <select name="currency" className="rounded-lg bg-slate-100 px-3 py-2 dark:bg-slate-800">
            <option>INR</option>
            <option>USD</option>
          </select>
          <input name="merchant" placeholder="Where" className="rounded-lg bg-slate-100 px-3 py-2 dark:bg-slate-800" />
          <select name="business_id" className="rounded-lg bg-slate-100 px-3 py-2 dark:bg-slate-800">
            {(businesses ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <button className="col-span-2 rounded-full bg-sky-600 py-2 text-white">Log</button>
        </form>
      </section>

      <section className="card">
        <h2 className="text-sm font-semibold text-slate-500">Recent</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {(expenses ?? []).map((e) => (
            <li key={e.id} className="flex justify-between">
              <span>
                {fmtDay(e.spent_at)} · {e.merchant ?? "Expense"}
              </span>
              <span>{money(Number(e.amount), e.currency)}</span>
            </li>
          ))}
          {!expenses?.length && <li className="text-slate-500">Nothing logged yet.</li>}
        </ul>
      </section>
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
