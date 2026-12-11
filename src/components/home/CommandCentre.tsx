import Link from "next/link";
import { Drafts } from "@/components/life/Drafts";
import { Section } from "@/components/ui/Page";
import { Icon } from "@/components/ui/icons";
import { Bar } from "@/components/ui/Ring";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { BalanceBars, SuggestionList } from "@/components/life/blocks";
import { IconAction, PopForm, WaterQuick } from "./quick";
import { addWater, logMeal, undoWater } from "@/app/(app)/health/actions";
import { captureExpense, captureNote, captureTask, captureWorkout, toggleQuestStep } from "@/app/(app)/life-actions";
import { markReplied, noReplyNeeded } from "@/app/(app)/tasks/actions";
import { payFixedNow } from "@/app/(app)/money/actions";
import { Delta, Dial, RecoveryBars, SleepBars, Spark, StrainGauge, recoveryBand, sleepBand, strainWord, type VitalDay } from "@/components/health/Vitals";
import { type TimelineEntry } from "./DayTimeline";
import { TimeGrid } from "@/components/calendar/TimeGrid";
import type { CalItem } from "@/lib/life/calendar-items";
import { FocusBoard } from "./FocusBoard";
import { Columns, Meter, SegmentBar, Stat } from "./viz";
import type { BusinessPulse, Quest, TaskItem, WaitingItem } from "@/lib/life/data";
import type { Horizon, horizonOf } from "@/lib/life/horizon";
import type { Lane } from "@/lib/life/lanes";
import { fmtDay, fmtTime } from "@/lib/time";
import { money, since } from "@/lib/life/format";

type Row = TaskItem & { h: ReturnType<typeof horizonOf> };
type TeamTask = TaskItem & { updated_at: string; last_update_text: string | null; last_update_by: string | null; last_update_at: string | null };
type Draft = Parameters<typeof Drafts>[0]["drafts"][number];
type Brief = { created_at: string; body: { headline?: string; focus?: string; protect?: string[]; note?: string; as_of?: string } } | null;

export type CommandCentreProps = {
  greeting: string;
  date: string;
  now: number;
  brief: Brief;
  briefRefreshing: boolean;
  refreshBrief: () => Promise<void>;
  health: VitalDay[];
  today: string;
  vit: { row: VitalDay | null; scored: VitalDay | null; lastScored: VitalDay | null };
  food: { kcal: number; kcalGoal: number; protein: number; proteinGoal: number; waterMl: number; waterGoal: number; meals: number };
  timeline: TimelineEntry[];
  calendar: { items: CalItem[]; workStart: number; workEnd: number };
  focus: Record<Horizon, Row[]>;
  replies: WaitingItem[];
  team: TeamTask[];
  pulse: BusinessPulse[];
  cash: {
    received: number;
    out: number;
    left: number;
    fixedDue: number;
    fixedPaid: number;
    paidCount: number;
    dueCount: number;
    overdue: number;
    dueSoon: { id: string; name: string; amount: number; currency: string; due: string; overdue: boolean }[];
    byCategory: [string, number][];
    goals: { id: string; name: string; target: number | string; saved: number | string | null; currency: string }[];
    invested: number;
  };
  balance: { planned: Record<Lane, number>; actual: Record<Lane, number>; target: Partial<Record<Lane, number>>; hasPlan: boolean };
  done: { day: string; mine: number; team: number }[];
  quests: Quest[];
  suggestions: Parameters<typeof SuggestionList>[0]["items"];
  drafts: Draft[];
  requests: { id: string; body: string; status: string }[];
  onboarded: boolean;
};

const STATUS: Record<string, { word: string; color: string }> = {
  red: { word: "Needs you", color: "var(--bad)" },
  amber: { word: "Watch", color: "var(--warn)" },
  green: { word: "On track", color: "var(--good)" },
};

function CardHead({ icon, title, right }: { icon: React.ReactNode; title: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="inline-flex items-center gap-2 text-[13px] font-medium">
        <span className="text-muted">{icon}</span>
        {title}
      </h2>
      {right}
    </div>
  );
}
const Acts = ({ children }: { children: React.ReactNode }) => <div className="flex items-center gap-0.5">{children}</div>;
const ICON = 13;
const TASK_FIELDS = [
  { name: "title", placeholder: "What needs doing?", required: true },
  { name: "due", placeholder: "Due", type: "date" as const },
  { name: "priority", placeholder: "Priority", defaultValue: "2", options: [{ value: "1", label: "Urgent" }, { value: "2", label: "High" }, { value: "3", label: "Normal" }, { value: "4", label: "Low" }] },
];
const EXPENSE_FIELDS = [
  { name: "amount", placeholder: "Amount (₹)", type: "number" as const, required: true },
  { name: "merchant", placeholder: "Where / what" },
  { name: "category", placeholder: "Category (Food, Travel…)" },
];
const MEAL_FIELDS = [{ name: "description", placeholder: "e.g. 2 rotis, dal, paneer sabzi", required: true }];
const WORKOUT_FIELDS = [
  { name: "kind", placeholder: "Gym, pickleball, walk…", required: true },
  { name: "minutes", placeholder: "Minutes", type: "number" as const },
];
const more = (href: string, label: string) => (
  <Link href={href} className="text-xs text-muted hover:text-ink">
    {label} →
  </Link>
);

/** What's happening right now, worked out live from the calendar (no AI, never stale). */
function nowLine(items: TimelineEntry[], now: number) {
  const live = items.find((i) => new Date(i.starts_at).getTime() <= now && new Date(i.ends_at).getTime() > now);
  const next = items.filter((i) => new Date(i.starts_at).getTime() > now).sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];
  const left = items.filter((i) => i.kind === "event" && i.lane !== "fitness" && new Date(i.ends_at).getTime() > now);
  const leftMin = left.reduce((s, i) => s + (new Date(i.ends_at).getTime() - Math.max(now, new Date(i.starts_at).getTime())) / 60000, 0);
  const freeMin = next ? Math.round((new Date(next.starts_at).getTime() - (live ? new Date(live.ends_at).getTime() : now)) / 60000) : null;
  return { live, next, leftCount: left.length, leftMin, freeMin };
}

export function CommandCentre(p: CommandCentreProps) {
  const { now, vit } = p;
  const th = vit.scored;
  const band = recoveryBand(th?.recovery_pct);
  const nl = nowLine(p.timeline, now);
  const asOf = p.brief?.body.as_of ?? p.brief?.created_at ?? null;
  const dayFrac = Math.max(0, Math.min(1, (((now + 5.5 * 3_600_000) % 86_400_000) / 3_600_000 - 7) / 15)); // 7 AM to 10 PM
  const byPerson = new Map<string, TeamTask[]>();
  for (const t of p.team) {
    const k = t.assignee?.name ?? "Someone";
    byPerson.set(k, [...(byPerson.get(k) ?? []), t]);
  }
  const people = [...byPerson.entries()].sort((a, b) => b[1].length - a[1].length);
  const doneWeek = p.done.slice(-7).reduce((s, d) => s + d.mine + d.team, 0);
  const donePrev = p.done.slice(-14, -7).reduce((s, d) => s + d.mine + d.team, 0);
  const pulseMax = Math.max(1, ...p.pulse.map((b) => b.overdue + b.today + b.week + b.long + b.team + b.replies));

  return (
    <div className="wide-page space-y-3">
      {/* Header + live strip */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight md:text-[28px]">{p.greeting}</h1>
          <p className="mt-1 text-sm text-muted">
            {p.date} · {fmtTime(new Date(now).toISOString())}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <PopForm button="chip" label="Task" icon={<Icon.plus size={13} />} action={captureTask} fields={TASK_FIELDS} submit="Add task" />
          <PopForm button="chip" label="Expense" icon={<Icon.money size={13} />} action={captureExpense} fields={EXPENSE_FIELDS} submit="Log expense" />
          <PopForm button="chip" label="Meal" icon={<Icon.food size={13} />} action={logMeal} fields={MEAL_FIELDS} submit="Log meal" wide />
          <PopForm button="chip" label="Workout" icon={<Icon.flame size={13} />} action={captureWorkout} fields={WORKOUT_FIELDS} submit="Log workout" />
          <PopForm button="chip" label="Note" icon={<Icon.journal size={13} />} action={captureNote} fields={[{ name: "body", placeholder: "A thought, an idea from a call…", required: true }]} submit="Save note" wide />
          <OpenMartha className="btn-quiet h-7 px-2 text-xs" prompt="What should I focus on right now?" send>
            <Icon.spark size={13} /> What now?
          </OpenMartha>
        </div>
      </header>

      {!p.onboarded && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4">
          <div>
            <p className="text-sm font-medium">Let&apos;s start with what you want</p>
            <p className="text-sm text-muted">A 20-minute chat with Martha about your goals, so everything else in Haven can be planned around them.</p>
          </div>
          <OpenMartha className="btn" mode="discovery" prompt="Let's do goal discovery." send>
            Start goal discovery
          </OpenMartha>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-3 2xl:grid-cols-6">
        <Stat
          icon={<Icon.clock size={15} />}
          tone="var(--team)"
          label={nl.live ? "Now" : "Next"}
          value={nl.live ? nl.live.title : nl.next ? nl.next.title : "Nothing else today"}
          sub={nl.live ? `until ${fmtTime(nl.live.ends_at)}${nl.next ? ` · then ${nl.next.title}` : ""}` : nl.next ? `${fmtTime(nl.next.starts_at)}${nl.freeMin != null && nl.freeMin > 0 ? ` · ${nl.freeMin >= 60 ? `${Math.floor(nl.freeMin / 60)}h ${nl.freeMin % 60}m` : `${nl.freeMin} min`} free` : ""}` : "The rest of the day is yours"}
        />
        <Stat icon={<Icon.calendar size={15} />} tone="var(--goal)" label="Meetings left today" value={nl.leftCount ? `${nl.leftCount} · ${Math.round((nl.leftMin / 60) * 10) / 10}h` : "None"} sub={nl.leftCount ? `last ends ${fmtTime(p.timeline.filter((i) => i.kind === "event" && i.lane !== "fitness").at(-1)?.ends_at ?? null)}` : "Deep work time"} />
        <Stat icon={<Icon.bolt size={15} />} tone="var(--bad)" label="Must go out today" value={`${p.focus.today.length} task${p.focus.today.length === 1 ? "" : "s"}`} sub={p.focus.today[0]?.title ?? "Nothing urgent"} />
        <Stat icon={<Icon.inbox size={15} />} tone="var(--warn)" label="Replies owed" value={p.replies.length} sub={p.replies[0] ? `Oldest: ${p.replies[0].who ?? p.replies[0].title}` : "All answered"} />
        <Stat icon={<Icon.users size={15} />} tone="var(--team)" label="With the team" value={p.team.length} sub={people[0] ? `${people[0][0]} has ${people[0][1].length}` : "Nothing handed off"} />
        <Stat icon={<Icon.heart size={15} />} tone={band.color} label="Recovery" value={th ? `${th.recovery_pct}% · ${band.word}` : "Not scored yet"} sub={th?.sleep_hours != null ? `${Math.round(th.sleep_hours * 10) / 10}h sleep` : undefined} />
      </div>

      {!!p.drafts.length && (
        <Section title={`Ready to send · ${p.drafts.length}`}>
          <Drafts drafts={p.drafts} />
        </Section>
      )}

      {/* Bento: one grid, fixed row heights on big screens so every edge lines up; cards scroll inside. */}
      <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-12 2xl:grid-rows-[600px_290px_330px_330px]">
        <section className="card bento 2xl:col-span-3">
            <CardHead
              icon={<Icon.spark size={14} />}
              title="From Martha"
              right={
                <div className="flex items-center gap-1">
                  <span className="mr-1 text-[11px] text-faint">{p.briefRefreshing ? "Updating…" : asOf ? `as of ${fmtTime(asOf)}` : ""}</span>
                  <IconAction action={p.refreshBrief} label="Rewrite for the rest of today">
                    <Icon.today size={ICON} />
                  </IconAction>
                  <OpenMartha className="grid h-6 w-6 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink" prompt="About today's brief: " >
                    <Icon.spark size={ICON} />
                  </OpenMartha>
                </div>
              }
            />
            {p.brief ? (
              <>
                <p className="text-[15px] leading-snug">{p.brief.body.headline}</p>
                {p.brief.body.focus && (
                  <p className="mt-2 text-[13px] text-muted">
                    <span className="text-ink">Focus:</span> {p.brief.body.focus}
                  </p>
                )}
                {!!p.brief.body.protect?.length && (
                  <ul className="mt-2 space-y-1">
                    {p.brief.body.protect.map((x) => (
                      <li key={x} className="flex gap-1.5 text-[12px] text-muted">
                        <Icon.lock size={12} className="mt-0.5 shrink-0 text-fitness" />
                        {x}
                      </li>
                    ))}
                  </ul>
                )}
                {p.brief.body.note && <p className="mt-2 rounded-lg bg-surface px-2.5 py-2 text-[12px] text-warn">{p.brief.body.note}</p>}
              </>
            ) : (
              <p className="text-sm text-muted">Your brief lands here at 7:45 AM. Tap the refresh icon to write it now.</p>
            )}
          </section>
        <section className="card bento 2xl:col-span-4">
            <CardHead
              icon={<Icon.calendar size={14} />}
              title="Today"
              right={
                <Acts>
                  <OpenMartha className="grid h-6 w-6 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink" prompt="Find me a free slot today for " >
                    <Icon.clock size={ICON} />
                  </OpenMartha>
                  <OpenMartha className="grid h-6 w-6 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink" prompt="Put this on my calendar: " >
                    <Icon.plus size={ICON} />
                  </OpenMartha>
                  {more("/calendar", "Calendar")}
                </Acts>
              }
            />
            <TimeGrid days={[p.today]} items={p.calendar.items} now={now} hourPx={42} height="460px" workStart={p.calendar.workStart} workEnd={p.calendar.workEnd} />
          </section>
        <section className="card bento lg:col-span-2 2xl:col-span-5">
            <CardHead
              icon={<Icon.check size={14} />}
              title="Your work, ranked"
              right={
                <Acts>
                  <PopForm label="Add a task" icon={<Icon.plus size={ICON} />} action={captureTask} fields={TASK_FIELDS} submit="Add task" />
                  {more("/tasks", "Tasks")}
                </Acts>
              }
            />
            <FocusBoard groups={p.focus} now={now} />
          </section>
        <section className="card bento 2xl:col-span-3 2xl:row-span-2">
            <CardHead
              icon={<Icon.health size={14} />}
              title="Body"
              right={
                <Acts>
                  <PopForm label="Log a meal (Martha estimates calories)" icon={<Icon.food size={ICON} />} action={logMeal} fields={MEAL_FIELDS} submit="Log meal" wide />
                  <PopForm label="Log a workout" icon={<Icon.flame size={ICON} />} action={captureWorkout} fields={WORKOUT_FIELDS} submit="Log workout" />
                  {more("/health", "Health")}
                </Acts>
              }
            />
            <div className="flex items-center gap-4">
              <Dial value={th?.recovery_pct ?? null} color={band.color} size={92} stroke={8} unit="%" label="Recovery" caption={th ? "recovery" : vit.lastScored ? `yday ${vit.lastScored.recovery_pct}%` : "recovery"} />
              <div className="min-w-0 flex-1 space-y-2.5">
                <div>
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="text-muted">Sleep</span>
                    <span className="tabular-nums">
                      {th?.sleep_hours != null ? `${Math.round(th.sleep_hours * 10) / 10}h` : "—"}
                      {th?.sleep_need_hours ? <span className="text-muted"> / {th.sleep_need_hours}h</span> : null}
                    </span>
                  </div>
                  <Bar value={th?.sleep_performance_pct ?? 0} color="var(--sleep)" className="mt-1" />
                  <p className="mt-0.5 text-[11px] text-muted">{th?.sleep_performance_pct != null ? `${th.sleep_performance_pct}% · ${sleepBand(th.sleep_performance_pct).word}` : ""}</p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-10">
                    <StrainGauge value={vit.row?.day_strain ?? null} size={40} stroke={5} caption={false} />
                  </div>
                  <div className="text-xs">
                    <p className="text-muted">Strain</p>
                    <p>{strainWord(vit.row?.day_strain)} · of 21</p>
                  </div>
                </div>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <p className="mb-1 text-[11px] text-muted">Recovery · 7 days</p>
                <RecoveryBars days={p.health} today={p.today} height={30} />
              </div>
              <div>
                <p className="mb-1 text-[11px] text-muted">Sleep vs need</p>
                <SleepBars days={p.health} today={p.today} height={30} />
              </div>
            </div>
            <div className="mt-3">
              <div className="flex items-baseline justify-between text-[11px] text-muted">
                <span>HRV {th?.hrv_ms ? <span className="text-ink">{Math.round(th.hrv_ms)} ms</span> : "—"}</span>
                <Delta days={p.health} pick={(x) => x.hrv_ms} better="up" unit=" ms" />
              </div>
              <Spark days={p.health} pick={(x) => x.hrv_ms} width={260} height={26} unit=" ms" />
            </div>
            <div className="mt-3 border-t border-line pt-3">
              <WaterQuick ml={p.food.waterMl} goalMl={p.food.waterGoal} add={addWater} undo={undoWater} />
            </div>
            <div className="mt-3 space-y-2">
              <Meter label="Calories" icon={<Icon.food size={12} />} value={p.food.kcal} target={p.food.kcalGoal} unit=" kcal" color="var(--goal)" pace={dayFrac} />
              <Meter label="Protein" icon={<Icon.flame size={12} />} value={p.food.protein} target={p.food.proteinGoal} unit=" g" color="var(--fitness)" pace={dayFrac} />
              {!p.food.meals && <p className="text-[11px] text-faint">No meals logged today. Use the meal icon above, or tell Martha.</p>}
            </div>
          </section>
        <section className="card bento 2xl:col-span-4">
            <CardHead icon={<Icon.inbox size={14} />} title={`Replies owed · ${p.replies.length}`} right={more("/tasks", "Inbox")} />
            {p.replies.length ? (
              <ul>
                {p.replies.slice(0, 6).map((r) => {
                  const days = r.since ? (now - new Date(r.since).getTime()) / 86_400_000 : 0;
                  return (
                    <li key={r.id} className="group flex items-center gap-3 border-t border-line py-2 first:border-0">
                      <Link href={r.href} className="min-w-0 flex-1">
                        <p className="truncate text-[13px]">{r.title}</p>
                        <p className="truncate text-[11px] text-muted">{[r.who, r.business].filter(Boolean).join(" · ")}</p>
                      </Link>
                      <Acts>
                        <OpenMartha className="grid h-6 w-6 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink" send prompt={`Draft my reply to "${r.title}"${r.who ? ` from ${r.who}` : ""}. Keep it short and in my voice, and reply to everyone on the thread.`}>
                          <Icon.send size={ICON} />
                        </OpenMartha>
                        <IconAction action={markReplied.bind(null, r.id)} label="I've replied">
                          <Icon.check size={ICON} />
                        </IconAction>
                        <IconAction action={noReplyNeeded.bind(null, r.id)} label="No reply needed">
                          <Icon.x size={ICON} />
                        </IconAction>
                      </Acts>
                      <div className="w-20 shrink-0">
                        <Bar value={Math.min(100, (days / 5) * 100)} color={days > 2 ? "var(--warn)" : "var(--muted)"} />
                        <p className={`mt-0.5 text-right text-[10.5px] tabular-nums ${days > 2 ? "text-warn" : "text-muted"}`}>{since(r.since)}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-muted">Nobody is waiting on a reply. Nice.</p>
            )}
          </section>
        <section className="card bento 2xl:col-span-5">
          <CardHead icon={<Icon.users size={14} />} title={`With the team · ${p.team.length}`} right={more("/tasks", "All")} />
          {people.length ? (
            <ul className="space-y-3">
              {people.slice(0, 6).map(([name, tasks]) => {
                const oldest = Math.max(...tasks.map((t) => (now - new Date(t.waiting_since ?? t.updated_at).getTime()) / 86_400_000));
                const latest = tasks.filter((t) => t.last_update_at).sort((a, b) => (b.last_update_at ?? "").localeCompare(a.last_update_at ?? ""))[0];
                return (
                  <li key={name}>
                    <div className="flex items-center gap-2.5">
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-surface text-[11px] font-semibold">{name[0]}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2 text-[13px]">
                          <span className="truncate">{name}</span>
                          <span className="shrink-0 text-[11px] tabular-nums text-muted">
                            {tasks.length} open · oldest <span className={oldest > 3 ? "text-warn" : ""}>{Math.round(oldest)}d</span>
                          </span>
                        </div>
                        <div className="mt-1 flex gap-[2px]">
                          {tasks.slice(0, 12).map((t) => {
                            const d = (now - new Date(t.waiting_since ?? t.updated_at).getTime()) / 86_400_000;
                            return <span key={t.id} title={`${t.title} · ${Math.round(d)}d`} className="h-1.5 flex-1 rounded-full" style={{ background: d > 5 ? "var(--bad)" : d > 2 ? "var(--warn)" : "var(--team)" }} />;
                          })}
                        </div>
                      </div>
                      <OpenMartha className="btn-quiet btn-sm shrink-0" send prompt={`Draft a short, friendly check-in to ${name} about what they have open from me: ${tasks.map((t) => `"${t.title}"`).join(", ")}. Put the context in the message itself, no links.`}>
                        Chase
                      </OpenMartha>
                    </div>
                    {latest?.last_update_text && (
                      <p className="mt-1 truncate pl-[38px] text-[11px] text-muted">
                        “{latest.last_update_text}” · {since(latest.last_update_at)} ago
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted">Nothing handed off right now.</p>
          )}
          {!!p.suggestions.length && (
            <div className="mt-4 border-t border-line pt-3">
              <p className="mb-1 text-xs font-medium text-muted">Hand these off?</p>
              <SuggestionList items={p.suggestions.slice(0, 2)} />
            </div>
          )}
        </section>
        <section className="card bento 2xl:col-span-4">
          <CardHead icon={<Icon.building size={14} />} title="Businesses" right={more("/tasks", "Priorities")} />
          <ul className="space-y-3.5">
            {p.pulse.map((b) => {
              const st = STATUS[b.status ?? ""] ?? { word: "Not set", color: "var(--faint)" };
              const open = b.overdue + b.today + b.week + b.long + b.team + b.replies;
              return (
                <li key={b.slug}>
                  <Link href={`/tasks?biz=${b.slug}`} className="block">
                    <div className="mb-1 flex items-baseline justify-between gap-2 text-[13px]">
                      <span className="truncate">{b.name}</span>
                      <span className="shrink-0 text-[11px]">
                        <span style={{ color: st.color }}>{st.word}</span>
                        <span className="text-muted"> · {b.done7} done this week</span>
                      </span>
                    </div>
                    <div style={{ width: `${Math.max(8, (open / pulseMax) * 100)}%` }}>
                      <SegmentBar
                        legend={false}
                        segments={[
                          { value: b.overdue, color: "var(--bad)", label: "overdue" },
                          { value: b.today, color: "color-mix(in srgb, var(--bad) 55%, var(--goal))", label: "today" },
                          { value: b.replies, color: "var(--warn)", label: "replies" },
                          { value: b.week, color: "var(--goal)", label: "this week" },
                          { value: b.team, color: "var(--team)", label: "with team" },
                          { value: b.long, color: "var(--admin)", label: "long run" },
                        ]}
                      />
                    </div>
                    <p className="mt-1 text-[11px] tabular-nums text-muted">
                      {[b.overdue && `${b.overdue} overdue`, b.today && `${b.today} today`, b.replies && `${b.replies} replies`, b.week && `${b.week} this week`, b.team && `${b.team} with team`, b.long && `${b.long} long run`].filter(Boolean).join(" · ") || "Nothing open"}
                    </p>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
        <section className="card bento 2xl:col-span-5">
          <CardHead
            icon={<Icon.money size={14} />}
            title="Money this month"
            right={
              <Acts>
                <PopForm label="Log an expense" icon={<Icon.plus size={ICON} />} action={captureExpense} fields={EXPENSE_FIELDS} submit="Log expense" />
                {more("/money", "Money")}
              </Acts>
            }
          />
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ["In", p.cash.received, "var(--good)"],
                ["Out", p.cash.out, "var(--ink)"],
                ["Left", p.cash.left, p.cash.left < 0 ? "var(--bad)" : "var(--ink)"],
              ] as const
            ).map(([k, v, c]) => (
              <div key={k} className="rounded-lg bg-surface px-3 py-2">
                <p className="label">{k}</p>
                <p className="big text-lg" style={{ color: c }}>
                  {money(v, "INR", true)}
                </p>
              </div>
            ))}
          </div>
          {p.cash.dueCount > 0 && (
            <div className="mt-3">
              <div className="mb-1 flex items-baseline justify-between text-xs">
                <span className="text-muted">Fixed costs paid</span>
                <span className="tabular-nums">
                  {p.cash.paidCount}/{p.cash.dueCount} · {money(p.cash.fixedPaid, "INR", true)} <span className="text-muted">of {money(p.cash.fixedDue, "INR", true)}</span>
                </span>
              </div>
              <div className="flex gap-[2px]">
                {Array.from({ length: p.cash.dueCount }, (_, i) => (
                  <span key={i} className="h-2 flex-1 rounded-sm" style={{ background: i < p.cash.paidCount ? "var(--good)" : i < p.cash.paidCount + p.cash.overdue ? "var(--warn)" : "var(--line)" }} />
                ))}
              </div>
              {!!p.cash.dueSoon.length && (
                <ul className="mt-2">
                  {p.cash.dueSoon.slice(0, 4).map((r) => (
                    <li key={r.id} className="flex items-center gap-2 py-0.5 text-[12px]">
                      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${r.overdue ? "bg-warn" : "bg-faint"}`} />
                      <span className="min-w-0 flex-1 truncate">{r.name}</span>
                      <span className={`tabular-nums text-[11px] ${r.overdue ? "text-warn" : "text-muted"}`}>{r.overdue ? "due" : fmtDay(`${r.due}T12:00:00+05:30`)}</span>
                      <span className="w-16 text-right tabular-nums">{money(r.amount, r.currency, true)}</span>
                      <IconAction action={payFixedNow.bind(null, r.id)} label={`Mark ${r.name} paid`}>
                        <Icon.check size={ICON} />
                      </IconAction>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {!!p.cash.byCategory.length && (
            <div className="mt-3 space-y-1.5">
              <p className="text-[11px] text-muted">Where it went</p>
              {p.cash.byCategory.slice(0, 5).map(([cat, v]) => (
                <div key={cat} className="grid grid-cols-[96px_1fr_64px] items-center gap-2 text-[12px]">
                  <span className="truncate text-muted">{cat}</span>
                  <Bar value={(v / Math.max(1, p.cash.byCategory[0][1])) * 100} color="var(--goal)" />
                  <span className="text-right tabular-nums">{money(v, "INR", true)}</span>
                </div>
              ))}
            </div>
          )}
          {!!p.cash.goals.length && (
            <div className="mt-3 space-y-2 border-t border-line pt-3">
              {p.cash.goals.slice(0, 3).map((g) => (
                <Meter key={g.id} label={g.name} value={Number(g.saved ?? 0)} target={Number(g.target)} color="var(--fitness)" icon={<Icon.goals size={12} />} />
              ))}
            </div>
          )}
          {!p.cash.dueCount && !p.cash.received && !p.cash.out && <p className="mt-3 text-sm text-muted">Add your fixed costs and income on the Money page, or just tell Martha.</p>}
        </section>
        <section className="card bento 2xl:col-span-3">
          <CardHead icon={<Icon.trend size={14} />} title="Momentum" right={<span className="text-[11px] text-muted">last 14 days</span>} />
          <div className="mb-2 flex items-baseline gap-2">
            <span className="big text-2xl">{doneWeek}</span>
            <span className="text-xs text-muted">closed in 7 days</span>
            {donePrev > 0 && (
              <span className={`text-xs ${doneWeek >= donePrev ? "text-good" : "text-bad"}`}>
                {doneWeek >= donePrev ? "▲" : "▼"} {Math.abs(Math.round(((doneWeek - donePrev) / donePrev) * 100))}% vs week before
              </span>
            )}
          </div>
          <Columns
            height={150}
            colors={["var(--ink)", "var(--team)"]}
            data={p.done.map((d) => ({ label: new Intl.DateTimeFormat("en-GB", { weekday: "narrow", timeZone: "UTC" }).format(new Date(`${d.day}T12:00:00Z`)), a: d.mine, b: d.team, highlight: d.day === p.today, title: `${d.day}: you ${d.mine}, team ${d.team}` }))}
          />
          <p className="mt-1.5 flex gap-3 text-[11px] text-muted">
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-ink" /> you
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-team" /> team
            </span>
          </p>
        </section>
        <section className="card bento 2xl:col-span-4">
          <CardHead icon={<Icon.week size={14} />} title="This week's balance" right={more("/tasks?cal=week", "Plan")} />
          <BalanceBars planned={p.balance.planned} actual={p.balance.actual} target={p.balance.target} />
          {!p.balance.hasPlan && (
            <p className="mt-3 text-xs text-muted">
              No plan yet this week.{" "}
              <Link href="/tasks?cal=week" className="underline">
                Ask Martha to draft one
              </Link>
            </p>
          )}
        </section>
        <section className="card bento 2xl:col-span-5">
          <CardHead icon={<Icon.goals size={14} />} title="Quests" right={more("/goals", "Goals")} />
          {p.quests.length ? (
            <ul className="space-y-3">
              {p.quests.map((q) => {
                const steps = Array.isArray(q.plan) ? q.plan : [];
                const doneSteps = steps.filter((x) => x.done).length;
                const pct = q.progress || (steps.length ? Math.round((doneSteps / steps.length) * 100) : 0);
                return (
                  <li key={q.id} className={`lane-${q.lane}`}>
                    <div className="flex items-center justify-between gap-2 text-[13px]">
                      <Link href={`/goals#q-${q.id}`} className="inline-flex min-w-0 items-center gap-2 hover:underline">
                        <span className="dot lane-dot" />
                        <span className="truncate">{q.title}</span>
                      </Link>
                      <span className="shrink-0 text-[11px] tabular-nums text-muted">
                        {steps.length ? `${doneSteps}/${steps.length} steps · ` : ""}
                        {pct}%
                      </span>
                    </div>
                    {steps.length ? (
                      <div className="mt-1.5 flex gap-[3px]">
                        {steps.map((x, i) => (
                          <form key={i} action={toggleQuestStep.bind(null, q.id, i)} className="flex-1">
                            <button title={`${x.done ? "Done" : "Mark done"}: ${x.step}`} className="block h-2 w-full rounded-full transition-opacity hover:opacity-70" style={{ background: x.done ? "var(--lane)" : "var(--line)" }} />
                          </form>
                        ))}
                      </div>
                    ) : (
                      <Bar value={pct} color="var(--lane)" className="mt-1.5" />
                    )}
                  </li>
                );
              })}
              <li className="text-[11px] text-faint">Tap a step to tick it off.</li>
            </ul>
          ) : (
            <p className="text-sm text-muted">No quests yet. Martha will help you set 3 to 5 goals for the next 90 days.</p>
          )}
          {p.requests.length > 0 && (
            <div className="mt-4 border-t border-line pt-3">
              <p className="mb-1 text-xs font-medium text-muted">From Aishu</p>
              <ul>
                {p.requests.slice(0, 3).map((r) => (
                  <li key={r.id} className="row text-sm">
                    <Icon.heart size={14} className="text-family" />
                    <span className="min-w-0 flex-1 truncate">{r.body}</span>
                    <span className="chip">{r.status}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
