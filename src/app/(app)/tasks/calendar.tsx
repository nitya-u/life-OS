import Link from "next/link";
import { io } from "next/cache";
import { Section } from "@/components/ui/Page";
import { Submit } from "@/components/ui/Submit";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { TimeGrid } from "@/components/calendar/TimeGrid";
import { calendarItems, workHours } from "@/lib/life/calendar-items";
import { TimeBlockPanel, type BlockTask } from "@/components/life/TimeBlockPanel";
import { db, latestPlan, score, type TaskItem } from "@/lib/life/data";
import { addDays, dayLabel, dueLabel, nowMs, weekStartIST, ymdIST } from "@/lib/life/format";
import { guessLane, type Lane } from "@/lib/life/lanes";
import { addPlanToCalendar, approvePlan, draftPlan } from "../life-actions";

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
  const [plan, blockable, items, hours] = await Promise.all([
    latestPlan(d, weekStart),
    view === "week" ? blockableTasks(d) : Promise.resolve(null),
    calendarItems(d, view === "day" ? today : weekStart, view === "day" ? addDays(today, 1) : addDays(weekStart, 7)),
    workHours(d),
  ]);
  const days = view === "day" ? [today] : Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  const toggle = (
    <div className="flex items-center gap-2">
    <Link href={`/calendar${view === "day" ? "?view=day" : ""}`} className="text-xs text-muted hover:text-ink">Full calendar →</Link>
    <div className="flex rounded-lg border border-line p-0.5 text-xs">
      {(["day", "week"] as const).map((v) => (
        <Link key={v} href={href(v)} scroll={false} className={`rounded-md px-2.5 py-1 ${view === v ? "bg-ink text-bg" : "text-muted hover:text-ink"}`}>
          {v === "day" ? "Day" : "Week"}
        </Link>
      ))}
    </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <Section title="Calendar" right={toggle}>
        {view === "day" ? (
          <>
            <p className="mb-1 text-xs text-muted">{dayLabel(today)} · every calendar, plus Martha&apos;s blocks (dashed)</p>
            <TimeGrid days={days} items={items} now={nowMs()} hourPx={44} height="min(62vh, 620px)" workStart={hours.start} workEnd={hours.end} />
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
            <div className="mt-4">
              <TimeGrid days={days} items={items} now={nowMs()} visible={3} hourPx={44} height="min(62vh, 620px)" workStart={hours.start} workEnd={hours.end} summary={false} />
            </div>
          </>
        )}
      </Section>
      {blockable && <TimeBlockPanel tasks={blockable.list} />}
    </div>
  );
}
