import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { Loading } from "@/components/Loading";
import { PageHeader } from "@/components/ui/Page";
import { Icon } from "@/components/ui/icons";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { TimeGrid } from "@/components/calendar/TimeGrid";
import { db } from "@/lib/life/data";
import { calendarItems, workHours } from "@/lib/life/calendar-items";
import { addDays, nowMs, weekStartIST, ymdIST } from "@/lib/life/format";

type View = "day" | "3" | "week";
const VIEWS: { key: View; label: string }[] = [
  { key: "day", label: "Day" },
  { key: "3", label: "3 days" },
  { key: "week", label: "Week" },
];

/** The full calendar (Nitya, 11 Dec): every account on one 24-hour grid, drag to move, tap for details. */
export default function Page(props: PageProps<"/calendar">) {
  return (
    <div className="wide-page">
      <Suspense fallback={<Loading />}>
        <Calendar searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function Calendar({ searchParams }: { searchParams: PageProps<"/calendar">["searchParams"] }) {
  await io();
  const sp = await searchParams;
  const view: View = sp.view === "day" || sp.view === "3" ? sp.view : "week";
  const today = ymdIST();
  const anchor = typeof sp.d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.d) ? sp.d : today;
  const weekStart = weekStartIST(new Date(`${anchor}T12:00:00+05:30`));
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const d = await db();
  const [items, hours] = await Promise.all([calendarItems(d, days[0], addDays(days[6], 1)), workHours(d)]);
  const href = (p: { view?: View; d?: string }) => `/calendar?${new URLSearchParams({ view: p.view ?? view, ...((p.d ?? anchor) !== today ? { d: p.d ?? anchor } : {}) })}`;
  const visibleDesk = view === "week" ? 7 : view === "3" ? 3 : 1;
  const range = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
  const label = `${range.format(new Date(`${days[0]}T12:00:00+05:30`))} – ${range.format(new Date(`${days[6]}T12:00:00+05:30`))}`;

  return (
    <>
      <PageHeader
        title="Calendar"
        sub={`${label} · every calendar, plus Martha's blocks (dashed)`}
        right={
          <>
            <div className="flex items-center gap-1">
              <Link href={href({ d: addDays(weekStart, -7) })} className="grid h-8 w-8 place-items-center rounded-lg border border-line text-muted hover:text-ink" aria-label="Previous week">
                <Icon.arrow size={14} className="rotate-180" />
              </Link>
              <Link href={href({ d: today })} className="btn-quiet btn-sm h-8">
                Today
              </Link>
              <Link href={href({ d: addDays(weekStart, 7) })} className="grid h-8 w-8 place-items-center rounded-lg border border-line text-muted hover:text-ink" aria-label="Next week">
                <Icon.arrow size={14} />
              </Link>
            </div>
            <div className="hidden rounded-lg border border-line p-0.5 text-xs lg:flex">
              {VIEWS.map((v) => (
                <Link key={v.key} href={href({ view: v.key })} className={`rounded-md px-2.5 py-1 ${view === v.key ? "bg-ink text-bg" : "text-muted hover:text-ink"}`}>
                  {v.label}
                </Link>
              ))}
            </div>
            <OpenMartha className="btn btn-sm h-8" send prompt="Look at my calendar for this week. Where is it overloaded, what should move, and where can I protect focus time, gym and family time? Suggest changes before making any.">
              <Icon.spark size={13} /> Tidy my week
            </OpenMartha>
          </>
        }
      />
      <div className="card hidden p-3 lg:block">
        <TimeGrid key={`d-${weekStart}-${view}`} days={days} items={items} now={nowMs()} visible={visibleDesk} hourPx={52} height="calc(100dvh - 230px)" workStart={hours.start} workEnd={hours.end} />
      </div>
      <div className="card p-2.5 lg:hidden">
        <TimeGrid key={`m-${weekStart}`} days={days} items={items} now={nowMs()} visible={1} hourPx={56} height="calc(100dvh - 300px)" workStart={hours.start} workEnd={hours.end} />
      </div>
    </>
  );
}
