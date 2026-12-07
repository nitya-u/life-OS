import { Suspense } from "react";
import Link from "next/link";
import { Loading } from "@/components/Loading";
import { PageHeader, Section, Empty } from "@/components/ui/Page";
import { Submit } from "@/components/ui/Submit";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { db } from "@/lib/life/data";
import { ymdIST } from "@/lib/life/format";
import { fmtDay } from "@/lib/time";
import { addScenario, movePriority, toggleNote } from "../life-actions";

async function PrioritiesContent() {
  const d = await db();
  const [{ data: businesses }, { data: scenarios }, { data: counts }] = await Promise.all([
    d.from("businesses").select("id, slug, name, priority, focus, status").eq("active", true).neq("slug", "personal").order("priority", { ascending: true, nullsFirst: false }).order("name"),
    d.from("martha_notes").select("id, body, valid_until, created_at, active, businesses(name)").eq("kind", "context").order("created_at", { ascending: false }).limit(20),
    d.from("tasks").select("business_id").in("status", ["todo", "doing", "inbox"]).eq("owner", "me"),
  ]);
  const open = new Map<string, number>();
  for (const t of counts ?? []) if (t.business_id) open.set(t.business_id, (open.get(t.business_id) ?? 0) + 1);
  const today = ymdIST();
  const list = (scenarios ?? []) as unknown as { id: string; body: string; valid_until: string | null; created_at: string; active: boolean; businesses: { name: string } | null }[];

  return (
    <>
      <PageHeader
        title="Priorities and scenarios"
        sub="Rank your businesses and tell Martha what's changing. She re-weighs tasks and can redraft the week."
        right={
          <OpenMartha className="btn" mode="recalibrate" prompt="Here's what's changed: ">
            Talk it through with Martha
          </OpenMartha>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Business priority">
          <ol>
            {(businesses ?? []).map((b, i) => (
              <li key={b.id} className="row">
                <span className="w-5 text-right text-sm tabular-nums text-muted">{i + 1}</span>
                <Link href={`/b/${b.slug}`} className="min-w-0 flex-1">
                  <span className="block text-sm">{b.name}</span>
                  <span className="block truncate text-[11px] text-muted">{b.focus ?? "No focus set"} · {open.get(b.id) ?? 0} open</span>
                </Link>
                <form action={movePriority.bind(null, b.slug, -1)}>
                  <button aria-label={`Move ${b.name} up`} className="btn-quiet btn-sm" disabled={i === 0}>
                    ↑
                  </button>
                </form>
                <form action={movePriority.bind(null, b.slug, 1)}>
                  <button aria-label={`Move ${b.name} down`} className="btn-quiet btn-sm" disabled={i === (businesses?.length ?? 0) - 1}>
                    ↓
                  </button>
                </form>
              </li>
            ))}
          </ol>
        </Section>
        <Section title="What's changing">
          <form action={addScenario} className="grid gap-2">
            <textarea name="body" rows={3} required placeholder="e.g. Investor meetings all next week, so Sherpa takes priority and Aeries can wait." className="field" />
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs text-muted" htmlFor="valid_until">
                Until
              </label>
              <input id="valid_until" name="valid_until" type="date" className="field w-auto" />
              <select name="business_id" className="field w-auto" aria-label="Business">
                <option value="">Any business</option>
                {(businesses ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-1.5 text-sm">
                <input type="checkbox" name="replan" defaultChecked /> Redraft the week
              </label>
            </div>
            <div>
              <Submit pending="Saving and replanning…">Tell Martha</Submit>
            </div>
          </form>
          <ul className="mt-4">
            {list.length ? (
              list.map((s) => {
                const expired = !!s.valid_until && s.valid_until < today;
                return (
                  <li key={s.id} className={`row items-start ${!s.active || expired ? "opacity-50" : ""}`}>
                    <span className="min-w-0 flex-1 text-sm">
                      {s.body}
                      <span className="block text-[11px] text-muted">
                        {[s.businesses?.name, fmtDay(s.created_at), s.valid_until ? `until ${fmtDay(s.valid_until)}` : null, expired ? "ended" : null].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <form action={toggleNote.bind(null, s.id, !s.active)}>
                      <button className="btn-quiet btn-sm">{s.active ? "Done" : "Restore"}</button>
                    </form>
                  </li>
                );
              })
            ) : (
              <Empty>No scenarios yet.</Empty>
            )}
          </ul>
        </Section>
      </div>
    </>
  );
}

export default function PrioritiesPage() {
  return (
    <Suspense fallback={<Loading />}>
      <PrioritiesContent />
    </Suspense>
  );
}
