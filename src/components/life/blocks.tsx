import Link from "next/link";
import { completeTask } from "@/app/(app)/actions";
import { acceptSuggestion, dismissSuggestion } from "@/app/(app)/life-actions";
import { TaskClear } from "./TaskClear";
import { Bar } from "@/components/ui/Ring";
import { Empty } from "@/components/ui/Page";
import { Icon } from "@/components/ui/icons";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { TaskChat } from "./TaskChat";
import type { Quest, TaskItem, WaitingItem } from "@/lib/life/data";
import { LANE_SHORT, LANES, type Lane } from "@/lib/life/lanes";
import { fmtTime, fmtDay } from "@/lib/time";
import { money, nowMs, since } from "@/lib/life/format";

export function LaneDot({ lane }: { lane: Lane }) {
  return <span className={`dot lane-dot lane-${lane}`} title={LANE_SHORT[lane]} />;
}

export function TaskList({ tasks, empty = "Nothing here.", showBusiness = true, plan = false }: { tasks: TaskItem[]; empty?: string; showBusiness?: boolean; plan?: boolean }) {
  if (!tasks.length) return <Empty>{empty}</Empty>;
  return (
    <ul>
      {tasks.map((t) => (
        <li key={t.id} id={`task-${t.id}`} className="row items-start">
          <form action={completeTask.bind(null, t.id)} className="pt-0.5">
            <button aria-label={`Mark "${t.title}" done`} className="grid h-[18px] w-[18px] place-items-center rounded-full border border-faint text-transparent hover:border-good hover:text-good">
              <Icon.check size={11} />
            </button>
          </form>
          <div className="min-w-0 flex-1">
            <p className="text-sm leading-snug">{t.title}</p>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted">
              <span className="inline-flex items-center gap-1">
                <LaneDot lane={t.lane} /> {LANE_SHORT[t.lane]}
              </span>
              {showBusiness && t.business && <span>{t.business.name}</span>}
              {t.due_at && <span className={new Date(t.due_at) < new Date() ? "text-bad" : ""}>Due {fmtDay(t.due_at)}</span>}
              {t.blocking_others && <span className="text-warn">Someone&apos;s waiting</span>}
              {t.income_estimate ? <span className="text-good">{money(t.income_estimate, "INR", true)}</span> : null}
              {t.priority === 1 && <span className="text-bad">Urgent</span>}
            </div>
            <TaskChat taskId={t.id} className="mt-1.5" />
          </div>
          {plan && (
            <OpenMartha
              className="btn-quiet btn-sm shrink-0"
              send
              prompt={`Make a plan for this task: "${t.title}"${t.business ? ` (${t.business.name})` : ""}. Tell me why it matters now, draft anything I need to send, suggest a time slot today or this week, and whether I should delegate it or chase someone.`}
            >
              Plan
            </OpenMartha>
          )}
        </li>
      ))}
    </ul>
  );
}

export function WaitingList({ items, limit = 6, empty = "Nobody is waiting on you. Nice." }: { items: WaitingItem[]; limit?: number; empty?: string }) {
  if (!items.length) return <Empty>{empty}</Empty>;
  return (
    <ul>
      {items.slice(0, limit).map((w) => (
        <li key={`${w.kind}-${w.id}`} className="row">
          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-surface text-muted">{w.kind === "reply" ? <Icon.inbox size={13} /> : <Icon.check size={13} />}</span>
          <Link href={w.href} className="min-w-0 flex-1">
            <p className="truncate text-sm">{w.title}</p>
            <p className="truncate text-[11px] text-muted">{[w.kind === "reply" ? "Reply owed" : "Task", w.who, w.business].filter(Boolean).join(" · ")}</p>
          </Link>
          <span className={`shrink-0 text-[11px] tabular-nums ${w.since && nowMs() - new Date(w.since).getTime() > 2 * 86_400_000 ? "text-warn" : "text-muted"}`}>{since(w.since)}</span>
        </li>
      ))}
      {items.length > limit && <li className="pt-2 text-xs text-muted">+{items.length - limit} more</li>}
    </ul>
  );
}

/** Planned vs actual vs target hours per lane: quiet bars, numbers on the right. */
export function BalanceBars({ planned, actual, target }: { planned: Record<Lane, number>; actual: Record<Lane, number>; target: Partial<Record<Lane, number>> }) {
  const lanes = LANES.filter((l) => l !== "admin" || planned.admin > 0 || actual.admin > 0);
  const max = Math.max(1, ...lanes.map((l) => Math.max(planned[l], actual[l], target[l] ?? 0)));
  return (
    <ul className="space-y-3">
      {lanes.map((l) => (
        <li key={l} className={`lane-${l}`}>
          <div className="mb-1 flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5">
              <span className="dot lane-dot" /> {LANE_SHORT[l]}
            </span>
            <span className="tabular-nums text-muted">
              <span className="text-ink">{fmtH(actual[l])}</span> / {fmtH(planned[l])} planned{target[l] ? ` · aim ${fmtH(target[l]!)}` : ""}
            </span>
          </div>
          <div className="relative h-1.5 overflow-hidden rounded-full bg-line">
            <div className="absolute inset-y-0 left-0 rounded-full opacity-35" style={{ width: `${(planned[l] / max) * 100}%`, background: "var(--lane)" }} />
            <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(actual[l] / max) * 100}%`, background: "var(--lane)" }} />
            {target[l] ? <div className="absolute inset-y-0 w-px bg-ink" style={{ left: `${(target[l]! / max) * 100}%` }} /> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
const fmtH = (h: number) => `${Math.round(h * 10) / 10}h`;

export function QuestList({ quests, compact = false, habit = true }: { quests: Quest[]; compact?: boolean; habit?: boolean }) {
  if (!quests.length) return <Empty>No quests yet. Martha will help you set 3 to 5 goals for the next 90 days.</Empty>;
  return (
    <ul className="space-y-3">
      {quests.map((q) => {
        const steps = Array.isArray(q.plan) ? q.plan : [];
        const doneSteps = steps.filter((x) => x.done).length;
        // Until Martha scores a quest, show progress through its plan steps.
        const pct = q.progress || (steps.length ? Math.round((doneSteps / steps.length) * 100) : 0);
        return (
        <li key={q.id} className={`lane-${q.lane}`}>
          <Link href={`/goals#q-${q.id}`} className="block">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="inline-flex min-w-0 items-center gap-2">
                <span className="dot lane-dot" />
                <span className="truncate">{q.title}</span>
              </span>
              <span className="shrink-0 text-xs tabular-nums text-muted">
                {!compact && steps.length ? `${doneSteps}/${steps.length} steps · ` : ""}
                {pct}%
              </span>
            </div>
            {!compact && steps.length > 1 ? (
              <div className="mt-1.5 flex gap-[2px]">
                {steps.map((x, i) => (
                  <span key={i} title={x.step} className="h-1.5 flex-1 rounded-full" style={{ background: x.done ? "var(--lane)" : "var(--line)" }} />
                ))}
              </div>
            ) : (
              <Bar value={pct} color="var(--lane)" className="mt-1.5" />
            )}
            {!compact && habit && q.system && <p className="mt-1 text-[11px] text-muted">Habit: {q.system}</p>}
          </Link>
        </li>
        );
      })}
    </ul>
  );
}

type Suggestion = { id: string; reason: string; minutes_saved: number | null; tasks: { id: string; title: string; due_at: string | null; source?: string | null; businesses: { name: string } | null } | null; people: { id: string; name: string; role: string | null } | null };

export function SuggestionList({ items, empty = "No delegation ideas right now." }: { items: Suggestion[]; empty?: string }) {
  if (!items.length) return <Empty>{empty}</Empty>;
  return (
    <ul>
      {items.map((s) => (
        <li key={s.id} className="row items-start">
          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-surface text-[11px] font-semibold">{s.people?.name?.[0] ?? "?"}</span>
          <div className="min-w-0 flex-1">
            <p className="text-sm leading-snug">{s.tasks?.title}</p>
            <p className="mt-0.5 text-[11px] text-muted">
              → {s.tasks?.source === "clickup" && !/^rahela/i.test(s.people?.name ?? "") ? `Rahela, for ${s.people?.name ?? "someone"}` : (s.people?.name ?? "someone")} · {s.reason}
              {s.minutes_saved ? ` · saves ~${s.minutes_saved} min` : ""}
            </p>
            <div className="mt-2 flex flex-wrap items-start gap-1.5">
              <form action={acceptSuggestion.bind(null, s.id)}>
                <button className="btn btn-sm">{s.tasks?.source === "clickup" ? "Send to Rahela" : "Delegate"}</button>
              </form>
              <form action={dismissSuggestion.bind(null, s.id)}>
                <button className="btn-quiet btn-sm">Keep it</button>
              </form>
              {s.tasks ? <TaskClear taskId={s.tasks.id} title={s.tasks.title} /> : null}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

type TimelineItem = { id: string; starts_at: string; ends_at: string; title: string; lane: Lane; kind: "event" | "block" | "task"; sub?: string | null };

/** A day as a list with hanging times, like Notion Calendar's agenda. */
export function DayList({ items, empty = "Nothing scheduled." }: { items: TimelineItem[]; empty?: string }) {
  if (!items.length) return <Empty>{empty}</Empty>;
  const now = nowMs();
  return (
    <ol className="space-y-1.5">
      {items.map((i) => {
        const past = new Date(i.ends_at).getTime() < now;
        const live = !past && new Date(i.starts_at).getTime() <= now;
        return (
          <li key={`${i.kind}-${i.id}`} className={`grid grid-cols-[52px_minmax(0,1fr)] items-start gap-2 lane-${i.lane} ${past ? "opacity-50" : ""}`}>
            <span className={`pt-1 text-right text-[11px] tabular-nums ${live ? "font-semibold text-ink" : "text-muted"}`}>{fmtTime(i.starts_at)}</span>
            <div className={`cal-block ${i.kind === "block" ? "draft" : ""}`}>
              <p className="truncate text-[13px]">{i.title}</p>
              <p className="truncate text-[11px] text-muted">
                {fmtTime(i.starts_at)}–{fmtTime(i.ends_at)}
                {i.sub ? ` · ${i.sub}` : ""}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
