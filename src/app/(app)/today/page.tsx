import { Suspense } from "react";
import { Loading } from "@/components/Loading";
import { PageHeader, Section } from "@/components/ui/Page";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { DayList, TaskList, WaitingList } from "@/components/life/blocks";
import { db, eventLane, iAmWaitingOn, latestPlan, myOpenTasks, todayEvents, waitingOnMe } from "@/lib/life/data";
import { dayLabel, since, weekStartIST, ymdIST } from "@/lib/life/format";

async function TodayContent() {
  const d = await db();
  const today = ymdIST();
  const [events, plan, waiting, tasks, theirs] = await Promise.all([todayEvents(d), latestPlan(d, weekStartIST()), waitingOnMe(d), myOpenTasks(d), iAmWaitingOn(d)]);
  const blocks = (plan?.blocks ?? []).filter((b) => ymdIST(new Date(b.starts_at)) === today);
  const mine = new Set(blocks.map((b) => b.google_event_id).filter(Boolean));
  const items = [
    ...events.filter((e) => !e.all_day && !mine.has(e.external_id)).map((e) => ({ id: e.id, starts_at: e.starts_at, ends_at: e.ends_at, title: e.title ?? "(busy)", lane: eventLane(e.kind), kind: "event" as const, sub: e.account })),
    ...blocks.map((b) => ({ id: b.id, starts_at: b.starts_at, ends_at: b.ends_at, title: b.title, lane: b.lane, kind: "block" as const, sub: b.reason })),
  ].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const allDay = events.filter((e) => e.all_day);

  return (
    <>
      <PageHeader
        title="Today"
        sub={dayLabel(today)}
        right={
          <>
            <OpenMartha className="btn-quiet" send prompt="Plan the rest of my day: what should I do in each free slot, and what can wait?">
              Plan my day
            </OpenMartha>
            {waiting.length > 0 && (
              <OpenMartha className="btn" send prompt="Let's do an unblock pass: go through who's waiting on me one by one, with a drafted reply or decision for each.">
                Unblock pass
              </OpenMartha>
            )}
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="space-y-4">
          <Section title="Your day">
            {allDay.length > 0 && <p className="mb-2 text-xs text-muted">All day: {allDay.map((e) => e.title).join(" · ")}</p>}
            <DayList items={items} empty="No meetings or planned blocks today." />
          </Section>
          <Section title={`You're waiting on · ${theirs.length}`}>
            {theirs.length ? (
              <ul>
                {theirs.slice(0, 8).map((t) => (
                  <li key={t.id} className="row">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{t.title}</span>
                      <span className="block truncate text-[11px] text-muted">{[t.assignee?.name, t.business?.name].filter(Boolean).join(" · ")}</span>
                    </span>
                    <OpenMartha className="btn-quiet btn-sm" send prompt={`Draft a short, friendly chaser to ${t.assignee?.name ?? "whoever has it"} about "${t.title}". Don't send it; show me first.`}>
                      Chase
                    </OpenMartha>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Nothing handed off right now.</p>
            )}
          </Section>
        </div>
        <div className="space-y-4">
          <Section title={`Waiting on you · ${waiting.length}`}>
            <WaitingList items={waiting} limit={10} />
            {waiting[0]?.since && <p className="mt-2 text-[11px] text-muted">Longest wait: {since(waiting[0].since)}</p>}
          </Section>
          <Section title="Your tasks, in Martha's order">
            <TaskList tasks={tasks.slice(0, 15)} plan empty="No open tasks. Add one with + or tell Martha." />
            {tasks.length > 15 && <p className="pt-2 text-xs text-muted">+{tasks.length - 15} more open tasks</p>}
          </Section>
        </div>
      </div>
    </>
  );
}

export default function TodayPage() {
  return (
    <Suspense fallback={<Loading />}>
      <TodayContent />
    </Suspense>
  );
}
