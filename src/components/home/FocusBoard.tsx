import Link from "next/link";
import { completeTask } from "@/app/(app)/actions";
import { setTaskHorizon } from "@/app/(app)/life-actions";
import { Icon } from "@/components/ui/icons";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { HorizonTabs } from "./HorizonTabs";
import { IconAction } from "./quick";
import { pushToTomorrow } from "@/app/(app)/life-actions";
import { HORIZON_LABEL, horizonOf, type Horizon } from "@/lib/life/horizon";
import type { TaskItem } from "@/lib/life/data";
import { fmtDay } from "@/lib/time";
import { money } from "@/lib/life/format";

type Row = TaskItem & { h: ReturnType<typeof horizonOf> };

const TONE: Record<Horizon, string> = { today: "var(--bad)", week: "var(--goal)", long: "var(--admin)" };
const HINT: Record<Horizon, string> = {
  today: "Has to go out today: client-facing, due, or holding someone up.",
  week: "Normal work for this week.",
  long: "Runs over days, or stuck on something outside your hands.",
};

/** One small segmented control per task: Today · Week · Long. */
function HorizonPicker({ t }: { t: Row }) {
  return (
    <div className="flex shrink-0 overflow-hidden rounded-md border border-line text-[10.5px]" aria-label="Rank this task">
      {(["today", "week", "long"] as const).map((h) => {
        const on = t.h.horizon === h;
        return (
          <form key={h} action={setTaskHorizon.bind(null, t.id, on && !t.h.auto ? "auto" : h)}>
            <button
              className={`px-1.5 py-0.5 ${on ? "text-ink" : "text-faint hover:text-ink"}`}
              style={on ? { background: `color-mix(in srgb, ${TONE[h]} ${t.h.auto ? 14 : 26}%, transparent)` } : undefined}
              title={on && !t.h.auto ? "Set by you. Click to let Haven decide again." : `Move to ${HORIZON_LABEL[h]}`}
            >
              {h === "today" ? "Today" : h === "week" ? "Week" : "Long"}
            </button>
          </form>
        );
      })}
    </div>
  );
}

function TaskRow({ t, now }: { t: Row; now: number }) {
  const overdue = t.due_at && new Date(t.due_at).getTime() < now;
  return (
    <li className="group flex items-start gap-2.5 border-t border-line py-2 first:border-0">
      <form action={completeTask.bind(null, t.id)} className="pt-0.5">
        <button aria-label={`Mark "${t.title}" done`} className="grid h-[17px] w-[17px] place-items-center rounded-full border border-faint text-transparent hover:border-good hover:text-good">
          <Icon.check size={10} />
        </button>
      </form>
      <div className="min-w-0 flex-1">
        <Link href={`/tasks#task-${t.id}`} className="block text-[13px] leading-snug hover:underline">
          {t.title}
        </Link>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-muted">
          {t.business && <span>{t.business.name}</span>}
          {t.due_at && <span className={overdue ? "text-bad" : ""}>{overdue ? "Was due" : "Due"} {fmtDay(t.due_at)}</span>}
          {t.blocking_others && t.h.horizon !== "long" && <span className="text-warn">Someone&apos;s waiting</span>}
          {t.income_estimate ? <span className="text-good">{money(t.income_estimate, "INR", true)}</span> : null}
          {t.estimate_min ? <span>~{t.estimate_min} min</span> : null}
          {t.h.horizon === "long" && (
            <details className="inline">
              <summary className="cursor-pointer list-none text-muted hover:text-ink">
                <Icon.hourglass size={11} className="mr-0.5 inline -translate-y-px" />
                {t.blocked_on ? `Waiting on ${t.blocked_on}` : t.h.why} · edit
              </summary>
              <form action={setTaskHorizon.bind(null, t.id, "long")} className="mt-1 flex gap-1">
                <input name="blocked_on" defaultValue={t.blocked_on ?? ""} placeholder="Waiting on… e.g. funds" className="field h-7 w-48 py-0 text-xs" />
                <button className="btn-quiet btn-sm">Save</button>
              </form>
            </details>
          )}
          {t.h.horizon !== "long" && t.h.auto && <span className="text-faint">{t.h.why}</span>}
        </div>
      </div>
      <div className="flex items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100">
        <OpenMartha className="grid h-6 w-6 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink" send prompt={`Help me with "${t.title}"${t.business ? ` (${t.business.name})` : ""}: draft what needs to go out, and suggest a time slot today.`}>
          <Icon.spark size={12} />
        </OpenMartha>
        <OpenMartha className="grid h-6 w-6 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink" prompt={`Hand off "${t.title}" to `}>
          <Icon.users size={12} />
        </OpenMartha>
        <IconAction action={pushToTomorrow.bind(null, t.id)} label="Not today: push to tomorrow">
          <Icon.clock size={12} />
        </IconAction>
        <span className="ml-1">
          <HorizonPicker t={t} />
        </span>
      </div>
    </li>
  );
}

/**
 * Nitya's open work in three lanes of time: Today (must go out), This week, Long run (stuck or
 * multi-day), as tabs. Haven guesses; one click re-ranks, and Martha learns from the same field.
 */
export function FocusBoard({ groups, now, limit = 12 }: { groups: Record<Horizon, Row[]>; now: number; limit?: number }) {
  const tabs = (["today", "week", "long"] as const).map((h) => {
    const rows = groups[h];
    return {
      key: h,
      label: HORIZON_LABEL[h],
      count: rows.length,
      color: TONE[h],
      hint: HINT[h],
      panel: (
        <>
          {rows.length ? (
            <ul>
              {rows.slice(0, limit).map((t) => (
                <TaskRow key={t.id} t={t} now={now} />
              ))}
              {rows.length > limit && (
                <li className="pt-1.5 text-[11px] text-muted">
                  <Link href="/tasks" className="hover:text-ink">
                    +{rows.length - limit} more on Tasks →
                  </Link>
                </li>
              )}
            </ul>
          ) : (
            <p className="py-1 text-[12px] text-faint">{h === "today" ? "Nothing has to go out today." : h === "long" ? "Nothing long-running or stuck." : "Clear."}</p>
          )}
          {h === "today" && rows.length > 0 && (
            <OpenMartha className="mt-2 text-[11px] text-muted hover:text-ink" send prompt="Look at my Today list in Haven. Put it in the order I should do it, given my calendar for the rest of the day, and draft anything that needs to go out.">
              <Icon.spark size={11} className="mr-1 inline" />
              Order these around my calendar
            </OpenMartha>
          )}
        </>
      ),
    };
  });
  return <HorizonTabs tabs={tabs} initial={groups.today.length ? "today" : "week"} />;
}
