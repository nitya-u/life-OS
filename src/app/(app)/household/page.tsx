import { Suspense } from "react";
import Link from "next/link";
import { Loading } from "@/components/Loading";
import { PageHeader, Section, Empty } from "@/components/ui/Page";
import { Submit } from "@/components/ui/Submit";
import { db } from "@/lib/life/data";
import { money, nowMs, since, ymdIST } from "@/lib/life/format";
import { fmtDay } from "@/lib/time";
import { addHouseholdItem, answerRequest } from "../life-actions";

async function HouseholdContent() {
  const d = await db();
  const monthStart = `${ymdIST().slice(0, 8)}01T00:00:00+05:30`;
  const [{ data: requests }, { data: items }, { data: spent }, { data: partner }] = await Promise.all([
    d.from("partner_requests").select("id, body, kind, status, due_on, response, created_at").order("created_at", { ascending: false }).limit(30),
    d.from("life_admin").select("id, title, category, provider, kept_in, renews_on, premium, shared").order("renews_on", { ascending: true, nullsFirst: false }),
    d.from("expenses").select("amount, currency, paid_by").is("business_id", null).eq("household", true).gte("spent_at", monthStart),
    d.from("household_members").select("name, email, user_id, active").eq("role", "partner").eq("active", true).maybeSingle(),
  ]);
  const open = (requests ?? []).filter((r) => r.status === "new" || r.status === "accepted");
  const closed = (requests ?? []).filter((r) => r.status === "done" || r.status === "declined").slice(0, 6);
  const paid = { nitya: 0, partner: 0, joint: 0 } as Record<string, number>;
  for (const e of spent ?? []) if (e.currency === "INR") paid[e.paid_by] = (paid[e.paid_by] ?? 0) + Number(e.amount);

  return (
    <>
      <PageHeader
        title="Household"
        sub={partner ? `Shared with ${partner.name}` : "Run the house together. Invite your wife from Settings."}
        right={
          !partner && (
            <Link href="/settings#partner" className="btn">
              Invite your wife
            </Link>
          )
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={`Requests from ${partner?.name ?? "your wife"} · ${open.length}`} className="lg:row-span-2">
          {open.length ? (
            <ul>
              {open.map((r) => (
                <li key={r.id} className="row items-start">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm">{r.body}</span>
                    <span className="block text-[11px] text-muted">{[r.kind, r.due_on ? `by ${fmtDay(r.due_on)}` : null, `${since(r.created_at)} ago`, r.status === "accepted" ? "on your list" : null].filter(Boolean).join(" · ")}</span>
                    <form className="mt-2 flex flex-wrap gap-1.5" action={answerRequest.bind(null, r.id, r.status === "new" ? "accepted" : "done")}>
                      <input name="response" placeholder="Reply (optional)" className="field h-8 max-w-56 py-0 text-xs" aria-label="Reply" />
                      <button className="btn btn-sm">{r.status === "new" ? "On it" : "Done"}</button>
                      {r.status === "new" && (
                        <button formAction={answerRequest.bind(null, r.id, "declined")} className="btn-quiet btn-sm">
                          Can&apos;t
                        </button>
                      )}
                    </form>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No requests. When your wife asks Martha for something, it lands here and on your Today list.</Empty>
          )}
          {closed.length > 0 && (
            <ul className="mt-3 border-t border-line pt-2">
              {closed.map((r) => (
                <li key={r.id} className="py-1 text-xs text-muted">
                  {r.status === "done" ? "✓" : "✕"} {r.body}
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Shared spending this month">
          <div className="grid grid-cols-3 gap-2">
            {[
              ["You", paid.nitya],
              [partner?.name ?? "Wife", paid.partner],
              ["Joint", paid.joint],
            ].map(([k, v]) => (
              <div key={k as string}>
                <p className="label">{k}</p>
                <p className="big text-xl">{money(v as number, "INR", true)}</p>
              </div>
            ))}
          </div>
          <Link href="/money" className="mt-3 inline-block text-xs text-muted hover:text-ink">
            All money →
          </Link>
        </Section>

        <Section title="Home records and renewals">
          {items?.length ? (
            <ul>
              {items.map((i) => {
                const soon = i.renews_on && new Date(i.renews_on).getTime() - nowMs() < 30 * 86_400_000;
                return (
                  <li key={i.id} className="row">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">
                        {i.title} {i.shared && <span className="chip">shared</span>}
                      </span>
                      <span className="block truncate text-[11px] text-muted">{[i.provider, i.kept_in ? `kept in ${i.kept_in}` : null, i.premium ? money(Number(i.premium)) : null].filter(Boolean).join(" · ")}</span>
                    </span>
                    {i.renews_on && <span className={`text-[11px] ${soon ? "text-warn" : "text-muted"}`}>renews {fmtDay(i.renews_on)}</span>}
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty>Home insurance, car, health cover, appliances, leases. Where each is kept and when it renews.</Empty>
          )}
          <details className="mt-3 border-t border-line pt-3">
            <summary className="cursor-pointer text-sm text-muted">Add a record</summary>
            <form action={addHouseholdItem} className="mt-2 grid gap-2 sm:grid-cols-2">
              <input name="title" required placeholder="e.g. Home insurance" className="field sm:col-span-2" />
              <select name="category" className="field" aria-label="Category">
                {["home", "insurance", "vehicle", "health", "legal", "tax", "subscription", "other"].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <input name="provider" placeholder="Provider" className="field" />
              <input name="kept_in" placeholder="Where the document is kept" className="field" />
              <input name="renews_on" type="date" className="field" aria-label="Renews on" />
              <input name="premium" inputMode="decimal" placeholder="Premium / cost (₹)" className="field" />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="shared" defaultChecked /> Share with my wife
              </label>
              <Submit>Add</Submit>
            </form>
            <p className="mt-2 text-[11px] text-muted">Policy and account numbers go in the encrypted vault, never here. Passwords never go in Haven.</p>
          </details>
        </Section>
      </div>
    </>
  );
}

export default function HouseholdPage() {
  return (
    <Suspense fallback={<Loading />}>
      <HouseholdContent />
    </Suspense>
  );
}
