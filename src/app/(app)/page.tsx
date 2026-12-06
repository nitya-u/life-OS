import { Suspense } from "react";
import { Loading } from "@/components/Loading";
import Link from "next/link";
import { serverClient } from "@/lib/supabase/server";
import { fmtTime, todayRange } from "@/lib/time";
import { TaskRow, type TaskLite } from "@/components/TaskRow";

async function TodayContent() {
  const db = await serverClient();
  const { ymd, start, end } = todayRange();
  const [events, top, inbox, health] = await Promise.all([
    db.from("calendar_events").select("id, title, starts_at, ends_at, all_day, kind").lt("starts_at", end).gt("ends_at", start).order("starts_at"),
    db
      .from("tasks")
      .select("id, title, priority, due_at, businesses(name, color)")
      .in("status", ["todo", "doing"])
      .eq("owner", "me")
      .order("priority")
      .order("due_at", { ascending: true, nullsFirst: false })
      .limit(3),
    db.from("tasks").select("id", { count: "exact", head: true }).eq("status", "inbox"),
    db.from("health_daily").select("recovery_pct, sleep_hours").eq("day", ymd).maybeSingle(),
  ]);
  const workout = events.data?.find((e) => e.kind === "workout");
  const dateLabel = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Calcutta", weekday: "long", day: "numeric", month: "long" }).format(new Date());

  return (
    <>
      <section>
        <h1 className="text-2xl font-semibold">{dateLabel}</h1>
        <p className="text-sm text-slate-500">
          {health.data?.recovery_pct != null ? `Recovery ${health.data.recovery_pct}% · ` : ""}
          {events.data?.filter((e) => e.kind === "meeting").length ?? 0} meetings
        </p>
      </section>

      <section className="card">
        <h2 className="text-sm font-semibold text-slate-500">Workout</h2>
        {workout ? (
          <p className="mt-1 text-lg">
            {workout.title} · {fmtTime(workout.starts_at)}–{fmtTime(workout.ends_at)}
          </p>
        ) : (
          <p className="mt-1 text-sm text-slate-500">No workout block on the calendar today. The planner will place one automatically from Week 3.</p>
        )}
      </section>

      <section className="card">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-semibold text-slate-500">Top 3</h2>
          <Link href="/inbox" className="text-xs text-sky-600">
            {inbox.count ?? 0} new in inbox →
          </Link>
        </div>
        {top.data?.length ? (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {top.data.map((t) => (
              <TaskRow key={t.id} task={t as unknown as TaskLite} />
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-slate-500">Nothing accepted yet. Review your inbox to pick today&apos;s priorities.</p>
        )}
      </section>

      <section className="card">
        <h2 className="text-sm font-semibold text-slate-500">Schedule</h2>
        <ul className="mt-2 space-y-2">
          {(events.data ?? []).map((e) => (
            <li key={e.id} className="flex gap-3 text-sm">
              <span className="w-20 shrink-0 text-slate-500">{e.all_day ? "All day" : fmtTime(e.starts_at)}</span>
              <span className={e.kind === "workout" ? "font-medium text-emerald-600" : ""}>{e.title}</span>
            </li>
          ))}
          {!events.data?.length && <li className="text-sm text-slate-500">No events. Connect a calendar in Settings.</li>}
        </ul>
      </section>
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
