import Link from "next/link";
import { io } from "next/cache";
import { Section } from "@/components/ui/Page";
import { Submit } from "@/components/ui/Submit";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { DayList } from "@/components/life/blocks";
import { TimeBlockPanel, type BlockTask } from "@/components/life/TimeBlockPanel";
import { db, eventLane, eventsBetween, latestPlan, score, type TaskItem } from "@/lib/life/data";
import { addDays, dayLabel, dueLabel, istInstant, weekStartIST, ymdIST } from "@/lib/life/format";
import { guessLane, type Lane } from "@/lib/life/lanes";
import { addPlanToCalendar, approvePlan, draftPlan } from "../life-actions";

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


/**
 * The calendar beside the task list (Nitya, 9 Dec): Day replaces the old Today page, Week replaces
 * the Week plan page (Martha's draft to approve, every calendar, and time-blocking tasks).
 */
export async function CalendarRail({ view, href }: { view: "day" | "week"; href: (cal: "day" | "week") => string }) {
  await io();
  const d = await db();
  const today = ymdIST();
  const weekStart = weekStartIST();
  const from = view === "day" ? istInstant(today, "00:00") : istInstant(weekStart, "00:00");
  const to = view === "day" ? istInstant(addDays(today, 1), "00:00") : istInstant(addDays(weekStart, 7), "00:00");
  const [plan, events, blockable] = await Promise.all([latestPlan(d, weekStart), eventsBetween(d, from, to), view === "week" ? blockableTasks(d) : Promise.resolve(null)]);
  const mine = new Set((plan?.blocks ?? []).map((b) => b.google_event_id).filter(Boolean));
  const items: Item[] = [
    ...events.filter((e) => !mine.has(e.external_id)).map((e) => {
      const taskLane = e.external_id ? blockable?.eventLane.get(e.external_id) : undefined;
      return { id: e.id, starts_at: e.starts_at, ends_at: e.ends_at, title: e.title ?? "(busy)", lane: taskLane ?? eventLane(e.kind), kind: taskLane ? ("task" as const) : ("event" as const), sub: e.account ?? e.business, all_day: e.all_day };
    }),
    ...(plan?.blocks ?? []).filter((b) => +new Date(b.starts_at) >= +new Date(from) && +new Date(b.starts_at) < +new Date(to)).map((b) => ({ id: b.id, starts_at: b.starts_at, ends_at: b.ends_at, title: b.title, lane: b.lane, kind: "block" as const, sub: b.moved_note ?? b.reason })),
  ].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const days = view === "day" ? [today] : Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).filter((day) => day >= today);

  const toggle = (
    <div className="flex rounded-lg border border-line p-0.5 text-xs">
      {(["day", "week"] as const).map((v) => (
        <Link key={v} href={href(v)} scroll={false} className={`rounded-md px-2.5 py-1 ${view === v ? "bg-ink text-bg" : "text-muted hover:text-ink"}`}>
          {v === "day" ? "Day" : "Week"}
        </Link>
      ))}
    </div>
  );

  return (
    <div className="space-y-4">
      <Section title="Calendar" right={toggle}>
        {view === "day" ? (
          <>
            <p className="mb-2 text-xs text-muted">{dayLabel(today)} · every calendar, plus Martha&apos;s blocks (dashed)</p>
            {items.some((i) => i.all_day) && <p className="mb-2 text-xs text-muted">All day: {items.filter((i) => i.all_day).map((i) => i.title).join(" · ")}</p>}
            <DayList items={items.filter((i) => !i.all_day)} empty="No meetings or blocks today." />
            <OpenMartha className="btn-quiet btn-sm mt-3" send prompt="Plan the rest of my day: what should I do in each free slot, and what can wait?">
              Plan my day
            </OpenMartha>
          </>
        ) : (
          <>
            <p className="text-sm leading-relaxed">{plan?.summary ?? "No plan for this week yet. Martha drafts one every Sunday at 6 PM, or ask for one now."}</p>
            <p className="mt-1 text-[11px] text-muted">{plan ? (plan.status === "approved" ? "Approved" : `Draft v${plan.version}, not approved yet`) : ""}</p>
            <form action={draftPlan} className="mt-2 flex gap-1.5">
              <input type="hidden" name="week_start" value={weekStart} />
              <input name="instruction" className="field h-8 min-w-0 flex-1 py-0 text-xs" placeholder={plan ? "Change anything? e.g. keep Thursday free" : "Anything to know first?"} aria-label="Instruction for the week plan" />
              <Submit className="btn-quiet btn-sm" pending="Planning…">
                {plan ? "Redraft" : "Draft"}
              </Submit>
            </form>
            {plan && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {plan.status !== "approved" ? (
                  <form action={approvePlan.bind(null, plan.id)}>
                    <Submit className="btn btn-sm" pending="Approving…">Approve plan</Submit>
                  </form>
                ) : (
                  <form action={addPlanToCalendar.bind(null, plan.id)}>
                    <Submit className="btn-quiet btn-sm" pending="Adding…">
                      {plan.blocks.some((b) => b.google_event_id) ? "Update Google Calendar" : "Add to Google Calendar"}
                    </Submit>
                  </form>
                )}
              </div>
            )}
            {!!plan?.parked.filter((b) => b.ends_at > new Date().toISOString() && !/workout/.test(b.moved_note ?? "")).length && (
              <p className="mt-2 text-[11px] text-warn">
                No free slot left for: {plan.parked.filter((b) => b.ends_at > new Date().toISOString() && !/workout/.test(b.moved_note ?? "")).map((b) => b.title).join(" · ")}. Free up time or redraft.
              </p>
            )}
            <div className="mt-4 space-y-4">
              {days.map((day) => (
                <div key={day}>
                  <p className="label mb-1.5">{dayLabel(day, { weekday: "long", day: "numeric", month: "short" })}{day === today ? " · today" : ""}</p>
                  <DayList items={items.filter((i) => !i.all_day && ymdIST(new Date(i.starts_at)) === day)} empty="Free." />
                </div>
              ))}
            </div>
          </>
        )}
      </Section>
      {blockable && <TimeBlockPanel tasks={blockable.list} />}
    </div>
  );
}
