import { Suspense } from "react";
import { notFound } from "next/navigation";
import { Loading } from "@/components/Loading";
import { PageHeader, Section, Empty } from "@/components/ui/Page";
import { Submit } from "@/components/ui/Submit";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { TaskList, WaitingList } from "@/components/life/blocks";
import { db, eventsBetween, iAmWaitingOn, myOpenTasks, waitingOnMe } from "@/lib/life/data";
import { addDays, istInstant, since, weekStartIST } from "@/lib/life/format";
import { fmtDay } from "@/lib/time";
import { saveBusinessFocus } from "../../life-actions";

const statusColor = (s: string | null) => (s === "red" ? "var(--bad)" : s === "amber" ? "var(--warn)" : s === "green" ? "var(--good)" : "var(--faint)");

async function BusinessContent({ params }: PageProps<"/b/[slug]">) {
  const { slug } = await params;
  const d = await db();
  const { data: b } = await d.from("businesses").select("id, slug, name, description, focus, priority, status, domains").eq("slug", slug).maybeSingle();
  if (!b) notFound();
  const ws = weekStartIST();
  const [tasks, waiting, theirs, events, { data: threads }, { data: notes }, { data: learned }, { data: accounts }] = await Promise.all([
    myOpenTasks(d, { businessId: b.id }),
    waitingOnMe(d, b.id),
    iAmWaitingOn(d, b.id),
    eventsBetween(d, istInstant(ws, "00:00"), istInstant(addDays(ws, 7), "00:00")),
    d.from("threads").select("id, subject, summary, status, last_message_at").eq("business_id", b.id).eq("is_bulk", false).order("last_message_at", { ascending: false }).limit(8),
    d.from("quick_notes").select("id, body, created_at").eq("business_id", b.id).order("created_at", { ascending: false }).limit(6),
    d.from("martha_notes").select("id, kind, body").eq("business_id", b.id).eq("active", true).limit(10),
    d.from("connected_accounts").select("external_account_id, status").eq("business_id", b.id),
  ]);
  const mine = events.filter((e) => e.business === b.name && !e.all_day);
  const meetingHours = mine.reduce((s, e) => s + (new Date(e.ends_at).getTime() - new Date(e.starts_at).getTime()) / 3_600_000, 0);
  const cats = new Map<string, typeof tasks>();
  for (const t of tasks) {
    const k = t.category ?? (t.lane === "goal" ? "Strategic" : "Operational");
    cats.set(k, [...(cats.get(k) ?? []), t]);
  }
  const order = ["Growth", "Strategic", "Operational"];
  const rankOf = (c: string) => (order.includes(c) ? order.indexOf(c) : 9);
  const catList = [...cats.entries()].sort((a, z) => rankOf(a[0]) - rankOf(z[0]));
  const income = tasks.reduce((s, t) => s + (t.income_estimate ?? 0), 0);

  return (
    <>
      <PageHeader
        title={
          <span className="inline-flex items-center gap-2.5">
            <span className="dot h-2.5 w-2.5" style={{ background: statusColor(b.status) }} /> {b.name}
          </span>
        }
        sub={b.focus ? `Focus: ${b.focus}` : (b.description ?? (accounts ?? []).map((a) => a.external_account_id).join(" · "))}
        right={
          <OpenMartha className="btn" mode="recalibrate" prompt={`Something's changed at ${b.name}: `}>
            Explain a change
          </OpenMartha>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ["Waiting on you", waiting.length],
          ["Your open tasks", tasks.length],
          ["Meetings this week", `${Math.round(meetingHours * 10) / 10}h`],
          ["Income in play", income ? `₹${Math.round(income / 1000)}k` : "—"],
        ].map(([k, v]) => (
          <div key={k as string} className="card">
            <p className="label">{k}</p>
            <p className="big mt-1 text-2xl">{v}</p>
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Waiting on you">
          <WaitingList items={waiting} limit={8} empty={`Nobody at ${b.name} is waiting on you.`} />
        </Section>
        <Section title="You're waiting on">
          {theirs.length ? (
            <ul>
              {theirs.map((t) => (
                <li key={t.id} className="row text-sm">
                  <span className="min-w-0 flex-1 truncate">{t.title}</span>
                  <span className="text-[11px] text-muted">{t.assignee?.name}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Nothing handed off.</Empty>
          )}
        </Section>
        <Section title="Tasks by category" className="lg:col-span-2">
          {catList.length ? (
            <div className="grid gap-6 md:grid-cols-3">
              {catList.map(([cat, list]) => (
                <div key={cat}>
                  <p className="label mb-1">
                    {cat} · {list.length}
                  </p>
                  <TaskList tasks={list.slice(0, 10)} showBusiness={false} />
                </div>
              ))}
            </div>
          ) : (
            <Empty>No open tasks here.</Empty>
          )}
        </Section>
        <Section title="Recent conversations">
          {threads?.length ? (
            <ul>
              {threads.map((t) => (
                <li key={t.id} className="row items-start">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{t.subject ?? "(no subject)"}</span>
                    {t.summary && <span className="block text-[11px] leading-snug text-muted">{t.summary}</span>}
                  </span>
                  <span className="shrink-0 text-[11px] text-muted">{since(t.last_message_at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No mail captured for {b.name} yet. Connect its inbox in Settings.</Empty>
          )}
        </Section>
        <Section title="Priority and focus">
          <form action={saveBusinessFocus.bind(null, b.slug)} className="grid gap-2">
            <input name="focus" defaultValue={b.focus ?? ""} placeholder="What matters most here this month" className="field" />
            <div className="flex gap-2">
              <input name="priority" defaultValue={b.priority ?? ""} inputMode="numeric" placeholder="Rank (1 = top)" className="field w-36" />
              <Submit className="btn-quiet">Save</Submit>
            </div>
          </form>
          {(learned?.length ?? 0) > 0 && (
            <>
              <p className="label mt-4">What Martha knows here</p>
              <ul className="mt-1 space-y-1 text-sm">
                {learned!.map((n) => (
                  <li key={n.id}>· {n.body}</li>
                ))}
              </ul>
            </>
          )}
          {(notes?.length ?? 0) > 0 && (
            <>
              <p className="label mt-4">Notes</p>
              <ul className="mt-1 space-y-1 text-sm">
                {notes!.map((n) => (
                  <li key={n.id}>
                    · {n.body} <span className="text-[11px] text-muted">{fmtDay(n.created_at)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Section>
      </div>
    </>
  );
}

export default function BusinessPage(props: PageProps<"/b/[slug]">) {
  return (
    <Suspense fallback={<Loading />}>
      <BusinessContent {...props} />
    </Suspense>
  );
}
