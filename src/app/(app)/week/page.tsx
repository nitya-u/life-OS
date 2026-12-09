import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { Loading } from "@/components/Loading";
import { PageHeader, Section } from "@/components/ui/Page";
import { Submit } from "@/components/ui/Submit";
import { BalanceBars, DayList } from "@/components/life/blocks";
import { TimeBlockPanel, type BlockTask } from "@/components/life/TimeBlockPanel";
import { db, eventLane, eventsBetween, latestPlan, score, weekBalance, type TaskItem } from "@/lib/life/data";
import { addDays, dayLabel, dueLabel, istInstant, minutesOfDayIST, weekStartIST, ymdIST } from "@/lib/life/format";
import { guessLane, LANE_SHORT, LANES, type Lane } from "@/lib/life/lanes";
import { fmtTime } from "@/lib/time";
import { addPlanToCalendar, approvePlan, draftPlan, removeBlock } from "../life-actions";

type Item = { id: string; starts_at: string; ends_at: string; title: string; lane: Lane; kind: "event" | "block" | "task"; sub: string | null; all_day?: boolean };

type OpenTask = {
  id: string;
  title: string;
  source: string | null;
  external_id: string | null;
  priority: number;
  due_at: string | null;
  lane: string | null;
  category: string | null;
  owner: string;
  blocking_others: boolean;
  waiting_since: string | null;
  income_estimate: number | null;
  quest_id: string | null;
  estimate_min: number | null;
  planned_min: number | null;
  businesses: { slug: string; name: string } | null;
};

/** Open tasks of Nitya's for the time-block list, ClickUp first, most urgent first, with their future blocks. */
async function blockableTasks(d: Awaited<ReturnType<typeof db>>) {
  const nowIso = new Date().toISOString();
  const [{ data: tasks }, { data: blocks }] = await Promise.all([
    d.from("tasks").select("id, title, source, external_id, priority, due_at, lane, category, owner, blocking_others, waiting_since, income_estimate, quest_id, estimate_min, planned_min, businesses(slug, name)").eq("owner", "me").in("status", ["todo", "doing"]).order("priority").order("due_at", { ascending: true, nullsFirst: false }).limit(200),
    d.from("task_blocks").select("task_id, starts_at, ends_at, external_event_id").gt("ends_at", nowIso).order("starts_at"),
  ]);
  const byTask = new Map<string, { starts_at: string; ends_at: string }[]>();
  for (const b of blocks ?? []) byTask.set(b.task_id, [...(byTask.get(b.task_id) ?? []), { starts_at: b.starts_at, ends_at: b.ends_at }]);
  const now = Date.now();
  const rows = ((tasks ?? []) as unknown as OpenTask[]).map((t) => ({ ...t, lane: guessLane({ lane: t.lane, category: t.category, owner: t.owner, blocking_others: t.blocking_others, business_slug: t.businesses?.slug, title: t.title }) }));
  rows.sort((a, b) => score(b as unknown as TaskItem, now) - score(a as unknown as TaskItem, now)); // same order "Add to calendar" uses
  const list: BlockTask[] = rows.map((t) => ({
    id: t.id,
    title: t.title,
    clickup: !!t.external_id,
    business: t.businesses?.name ?? null,
    lane: t.lane,
    priority: t.priority,
    due: t.due_at ? dueLabel(t.due_at, now) : null,
    estimate_min: t.estimate_min,
    planned_min: t.planned_min,
    url: t.external_id ? `https://app.clickup.com/t/${t.external_id}` : null,
    blocks: byTask.get(t.id) ?? [],
  }));
  const laneOf = new Map(list.map((t) => [t.id, t.lane as Lane]));
  const eventLane_ = new Map((blocks ?? []).filter((b) => b.external_event_id).map((b) => [b.external_event_id as string, laneOf.get(b.task_id) ?? ("goal" as Lane)]));
  return { list, eventLane: eventLane_ };
}

const START_H = 6;
const END_H = 23;
const PX = 44; // per hour

async function WeekContent({ searchParams }: PageProps<"/week">) {
  const sp = await searchParams;
  await io();
  const thisWeek = weekStartIST();
  const weekStart = sp.w === "next" ? addDays(thisWeek, 7) : thisWeek;
  const d = await db();
  const [plan, events, balance, blockable] = await Promise.all([latestPlan(d, weekStart), eventsBetween(d, istInstant(weekStart, "00:00"), istInstant(addDays(weekStart, 7), "00:00")), weekBalance(d, weekStart), blockableTasks(d)]);
  const mine = new Set((plan?.blocks ?? []).map((b) => b.google_event_id).filter(Boolean));
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const items: Item[] = [
    ...events.filter((e) => !mine.has(e.external_id)).map((e) => {
      const taskLane = e.external_id ? blockable.eventLane.get(e.external_id) : undefined;
      return { id: e.id, starts_at: e.starts_at, ends_at: e.ends_at, title: e.title ?? "(busy)", lane: taskLane ?? eventLane(e.kind), kind: taskLane ? ("task" as const) : ("event" as const), sub: e.business, all_day: e.all_day };
    }),
    ...(plan?.blocks ?? []).map((b) => ({ id: b.id, starts_at: b.starts_at, ends_at: b.ends_at, title: b.title, lane: b.lane, kind: "block" as const, sub: b.reason })),
  ];
  const byDay = new Map(days.map((day) => [day, items.filter((i) => ymdIST(new Date(i.starts_at)) === day).sort((a, b) => a.starts_at.localeCompare(b.starts_at))]));
  const today = ymdIST();
  const planned = Object.fromEntries(LANES.map((l) => [l, Number(plan?.balance?.[l] ?? 0)])) as Record<Lane, number>;

  return (
    <>
      <PageHeader
        title="Week plan"
        sub={`${dayLabel(weekStart, { day: "numeric", month: "short" })} – ${dayLabel(addDays(weekStart, 6), { day: "numeric", month: "short" })}${plan ? ` · ${plan.status === "approved" ? "approved" : `draft v${plan.version}`}` : ""}`}
        right={
          <div className="flex rounded-lg border border-line p-0.5 text-sm">
            <Link href="/week" className={`rounded-md px-3 py-1 ${weekStart === thisWeek ? "bg-hover" : "text-muted"}`}>
              This week
            </Link>
            <Link href="/week?w=next" className={`rounded-md px-3 py-1 ${weekStart !== thisWeek ? "bg-hover" : "text-muted"}`}>
              Next week
            </Link>
          </div>
        }
      />

      <div className="mb-4 grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <section className="card">
          <p className="label">Martha&apos;s note</p>
          <p className="mt-1 text-[15px] leading-relaxed">{plan?.summary ?? "No plan for this week yet. Martha drafts one every Sunday at 6 PM, or ask for one now."}</p>
          <form action={draftPlan} className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input type="hidden" name="week_start" value={weekStart} />
            <input name="instruction" className="field flex-1" placeholder={plan ? "Change anything? e.g. keep Thursday free, more gym" : "Anything to know first? (optional)"} />
            <Submit className={plan ? "btn-quiet" : "btn"} pending="Martha is planning… (about a minute)">
              {plan ? "Redraft" : "Draft my week"}
            </Submit>
          </form>
          {plan && (
            <div className="mt-3 flex flex-wrap gap-2">
              {plan.status !== "approved" && (
                <form action={approvePlan.bind(null, plan.id)}>
                  <Submit pending="Approving…">Approve plan</Submit>
                </form>
              )}
              {plan.status === "approved" && (
                <form action={addPlanToCalendar.bind(null, plan.id)}>
                  <Submit className="btn-quiet" pending="Adding…">
                    {plan.blocks.some((b) => b.google_event_id) ? "Update Google Calendar" : "Add to Google Calendar"}
                  </Submit>
                </form>
              )}
            </div>
          )}
        </section>
        <Section title="Balance">
          <BalanceBars planned={planned} actual={balance.actual} target={balance.target} />
        </Section>
      </div>

      <div className="hidden gap-4 md:grid xl:grid-cols-[340px_minmax(0,1fr)]">
      <div className="xl:sticky xl:top-6 xl:self-start">
        <TimeBlockPanel tasks={blockable.list} />
      </div>
      {/* Desktop: calendar grid like Notion Calendar */}
      <section className="card hidden overflow-hidden p-0 md:block">
        <div className="grid grid-cols-[48px_repeat(7,minmax(0,1fr))] border-b border-line text-xs">
          <div />
          {days.map((day) => (
            <div key={day} className={`border-l border-line px-2 py-2 ${day === today ? "text-ink" : "text-muted"}`}>
              <span className="font-medium">{dayLabel(day, { weekday: "short" })}</span>{" "}
              <span className={day === today ? "rounded-full bg-bad px-1.5 py-0.5 text-white" : ""}>{dayLabel(day, { day: "numeric" })}</span>
              {(byDay.get(day) ?? []).filter((i) => i.all_day).map((i) => (
                <p key={i.id} className={`cal-block lane-${i.lane} mt-1 truncate`}>
                  {i.title}
                </p>
              ))}
            </div>
          ))}
        </div>
        <div className="relative grid max-h-[70vh] grid-cols-[48px_repeat(7,minmax(0,1fr))] overflow-y-auto">
          <div className="relative" style={{ height: (END_H - START_H) * PX }}>
            {Array.from({ length: END_H - START_H }, (_, i) => (
              <span key={i} className="absolute right-2 -translate-y-1/2 text-[10px] tabular-nums text-faint" style={{ top: i * PX }}>
                {i === 0 ? "" : `${(START_H + i) % 12 || 12}${START_H + i < 12 ? "a" : "p"}`}
              </span>
            ))}
          </div>
          {days.map((day) => (
            <div key={day} className="relative border-l border-line" style={{ height: (END_H - START_H) * PX }}>
              {Array.from({ length: END_H - START_H }, (_, i) => (
                <div key={i} className="absolute inset-x-0 border-t border-line/60" style={{ top: i * PX }} />
              ))}
              {(byDay.get(day) ?? [])
                .filter((i) => !i.all_day)
                .map((i) => {
                  const top = ((minutesOfDayIST(i.starts_at) - START_H * 60) / 60) * PX;
                  const h = Math.max(18, ((new Date(i.ends_at).getTime() - new Date(i.starts_at).getTime()) / 3_600_000) * PX - 2);
                  if (top + h < 0 || top > (END_H - START_H) * PX) return null;
                  return (
                    <div key={`${i.kind}-${i.id}`} className={`cal-block lane-${i.lane} ${i.kind === "block" ? "draft" : ""} group absolute inset-x-1 overflow-hidden`} style={{ top: Math.max(0, top), height: h }} title={`${i.title}${i.sub ? `\n${i.sub}` : ""}`}>
                      <p className="truncate font-medium">
                        {i.kind === "task" && <span className="mr-1 text-[9px] opacity-80">◆</span>}
                        {i.title}
                      </p>
                      {h > 30 && (
                        <p className="truncate text-[10px] text-muted">
                          {fmtTime(i.starts_at)}
                          {i.kind === "block" && i.sub ? ` · ${i.sub}` : ""}
                        </p>
                      )}
                      {i.kind === "block" && plan?.status !== "approved" && (
                        <form action={removeBlock.bind(null, i.id)} className="absolute right-0.5 top-0.5 hidden group-hover:block">
                          <button aria-label={`Remove ${i.title}`} className="rounded bg-bg px-1 text-[10px] text-muted hover:text-bad">
                            ✕
                          </button>
                        </form>
                      )}
                    </div>
                  );
                })}
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-4 border-t border-line px-4 py-2 text-[11px] text-muted">
          {LANES.map((l) => (
            <span key={l} className={`inline-flex items-center gap-1.5 lane-${l}`}>
              <span className="dot lane-dot" /> {LANE_SHORT[l]}
            </span>
          ))}
          <span>Dashed = Martha&apos;s plan · solid = your calendar · ◆ = a task you time-blocked</span>
        </div>
      </section>
      </div>

      {/* Phone: agenda per day */}
      <div className="space-y-3 md:hidden">
        {days.map((day) => (
          <Section key={day} title={`${dayLabel(day, { weekday: "long", day: "numeric", month: "short" })}${day === today ? " · today" : ""}`}>
            <DayList items={(byDay.get(day) ?? []).filter((i) => !i.all_day)} empty="Free." />
          </Section>
        ))}
      </div>
    </>
  );
}

export default function WeekPage(props: PageProps<"/week">) {
  return (
    <Suspense fallback={<Loading />}>
      <WeekContent {...props} />
    </Suspense>
  );
}
