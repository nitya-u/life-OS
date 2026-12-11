"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { openMartha } from "@/components/martha/OpenMartha";
import { Icon } from "@/components/ui/icons";
import { busyMinutes, clashes, clock, dur, freeGaps, layoutDay, snap } from "@/lib/life/cal-layout";
import { moveCalendarItem, type EventInsight, type MoveResult } from "@/app/(app)/calendar/actions";
import type { CalItem } from "@/lib/life/calendar-items";
import { EventSheet } from "./EventSheet";

const DAY = 1440;
const GUTTER = 44;
const dayStart = (ymd: string) => Date.parse(`${ymd}T00:00:00+05:30`);
const isoAt = (ymd: string, min: number) => new Date(dayStart(ymd) + min * 60_000).toISOString();
const ymdOf = (ms: number) => new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 10);
const dayName = (ymd: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", ...opts }).format(new Date(`${ymd}T12:00:00+05:30`));

type Drag = {
  item: CalItem;
  mode: "move" | "resize";
  x0: number;
  y0: number;
  day0: number; // index into visible days
  s0: number; // minutes from that day's midnight
  e0: number;
  active: boolean;
  touch: boolean;
  timer: number | null;
  dMin: number;
  dDay: number;
};

type Toast = { text: string; undo?: () => void; martha?: string } | null;

/**
 * A Google/Notion-Calendar style time grid: the full 24 hours, events as tall as they are long,
 * free time visible, drag to move (hold first on a phone), drag the bottom edge to resize, tap for details.
 */
export function TimeGrid({
  days,
  items,
  now: serverNow,
  visible = days.length,
  hourPx = 48,
  height = "min(70vh, 640px)",
  workStart = 10 * 60,
  workEnd = 19 * 60,
  summary = true,
  loadInsight,
}: {
  days: string[];
  items: CalItem[];
  now: number;
  visible?: number;
  hourPx?: number;
  height?: string;
  workStart?: number;
  workEnd?: number;
  summary?: boolean;
  /** Only for previews; the real thing asks the server. */
  loadInsight?: (kind: CalItem["kind"], id: string) => Promise<EventInsight | null>;
}) {
  const router = useRouter();
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  const today = ymdOf(now);

  // Optimistic moves sit on top of the server's items until the next refresh brings new ones.
  const [over, setOver] = useState<Record<string, { starts_at: string; ends_at: string }>>({});
  const [seenItems, setSeenItems] = useState(items);
  if (items !== seenItems) {
    setSeenItems(items);
    setOver({});
  }
  const all = useMemo(() => items.map((i) => (over[`${i.kind}:${i.id}`] ? { ...i, ...over[`${i.kind}:${i.id}`] } : i)), [items, over]);

  const firstIdx = Math.max(0, days.indexOf(today));
  const [offset, setOffset] = useState(Math.min(firstIdx, Math.max(0, days.length - visible)));
  const shown = days.slice(offset, offset + visible);

  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<CalItem | null>(null);
  const [confirm, setConfirm] = useState<{ item: CalItem; starts_at: string; ends_at: string } | null>(null);
  const [toast, setToast] = useState<Toast>(null);
  const [, startTransition] = useTransition();

  // Open on the useful part of the day: an hour before now on today, else the first event or 8 AM.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const nowMin = (now - dayStart(today)) / 60_000;
    const firsts = all.filter((i) => !i.all_day && shown.includes(ymdOf(Date.parse(i.starts_at)))).map((i) => (Date.parse(i.starts_at) - dayStart(ymdOf(Date.parse(i.starts_at)))) / 60_000);
    const focus = shown.includes(today) ? nowMin - 60 : Math.min(8 * 60, ...firsts) - 30;
    el.scrollTop = Math.max(0, (focus / 60) * hourPx);
    // Only on first paint and when the visible days change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown.join(",")]);

  // Phones: once a hold-to-drag starts, stop the page from scrolling under the finger.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const stop = (e: TouchEvent) => {
      if (dragRef.current?.active) e.preventDefault();
    };
    el.addEventListener("touchmove", stop, { passive: false });
    return () => el.removeEventListener("touchmove", stop);
  }, []);

  // Per-day layout: clip multi-day events to the day, then columns, clashes and free time.
  const perDay = shown.map((ymd) => {
    const s0 = dayStart(ymd);
    const its = all
      .filter((i) => !i.all_day && Date.parse(i.ends_at) > s0 && Date.parse(i.starts_at) < s0 + DAY * 60_000)
      .map((i) => ({ ...i, s: Math.max(0, (Date.parse(i.starts_at) - s0) / 60_000), e: Math.min(DAY, Math.max((Date.parse(i.starts_at) - s0) / 60_000 + 15, (Date.parse(i.ends_at) - s0) / 60_000)), key: `${i.kind}:${i.id}` }));
    const placed = layoutDay(its);
    const clash = clashes(its.filter((i) => !i.declined).map((i) => ({ key: i.key, s: i.s, e: i.e, hard: i.kind === "event" })));
    const busy = its.filter((i) => !i.declined).map((i) => ({ s: i.s, e: i.e }));
    const nowMin = (now - s0) / 60_000;
    const from = ymd < today ? workEnd : ymd === today ? Math.max(workStart, snap(nowMin + 7, 15)) : workStart;
    const gaps = freeGaps(busy, from, workEnd, 45);
    const meetMin = busyMinutes(its.filter((i) => i.kind === "event" && i.others > 0 && !i.declined));
    const freeWork = freeGaps(busy, workStart, workEnd, 15).reduce((a, g) => a + g.e - g.s, 0);
    const longest = Math.max(0, ...freeGaps(busy, from, workEnd, 15).map((g) => g.e - g.s));
    const allDay = all.filter((i) => i.all_day && ymdOf(Date.parse(i.starts_at)) <= ymd && ymdOf(Date.parse(i.ends_at) - 1) >= ymd);
    return { ymd, placed, clash, gaps, meetMin, freeWork, longest, allDay, nowMin, its };
  });

  const px = (min: number) => (min / 60) * hourPx;
  const colW = () => (gridRef.current ? (gridRef.current.getBoundingClientRect().width - GUTTER) / shown.length : 100);

  function down(e: React.PointerEvent, item: CalItem & { s: number; e: number }, dayIdx: number, mode: "move" | "resize") {
    if (e.button !== 0) return;
    e.stopPropagation();
    const touch = e.pointerType !== "mouse";
    const d: Drag = { item, mode, x0: e.clientX, y0: e.clientY, day0: dayIdx, s0: item.s, e0: item.e, active: false, touch, timer: null, dMin: 0, dDay: 0 };
    if (touch && item.movable)
      d.timer = window.setTimeout(() => {
        if (dragRef.current !== d) return;
        d.active = true;
        navigator.vibrate?.(12);
        setDrag({ ...d });
      }, 320);
    dragRef.current = d;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  }

  function move(e: React.PointerEvent) {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.x0;
    const dy = e.clientY - d.y0;
    if (!d.active) {
      if (d.touch) {
        // Finger moved before the hold finished: it's a scroll, not a drag.
        if (Math.hypot(dx, dy) > 8) cancel();
        return;
      }
      if (!d.item.movable || Math.hypot(dx, dy) < 5) return;
      d.active = true;
    }
    d.dMin = snap((dy / hourPx) * 60, 15);
    d.dDay = shown.length > 1 && d.mode === "move" ? Math.max(-d.day0, Math.min(shown.length - 1 - d.day0, Math.round(dx / colW()))) : 0;
    // Nudge the scroll when dragging near the top or bottom edge.
    const el = scroller.current;
    if (el) {
      const r = el.getBoundingClientRect();
      if (e.clientY < r.top + 36) el.scrollTop -= 10;
      else if (e.clientY > r.bottom - 36) el.scrollTop += 10;
    }
    setDrag({ ...d });
  }

  function cancel() {
    const d = dragRef.current;
    if (d?.timer) window.clearTimeout(d.timer);
    dragRef.current = null;
    setDrag(null);
  }

  function up() {
    const d = dragRef.current;
    if (!d) return;
    if (d.timer) window.clearTimeout(d.timer);
    dragRef.current = null;
    setDrag(null);
    if (!d.active) {
      setSelected(d.item);
      return;
    }
    const { s, e } = target(d);
    if (s === d.s0 && e === d.e0 && d.dDay === 0) return;
    const ymd = shown[d.day0 + d.dDay];
    const len = d.e0 - d.s0;
    // Keep the real length for events that run past midnight (clipped on screen).
    const realLen = (Date.parse(d.item.ends_at) - Date.parse(d.item.starts_at)) / 60_000;
    const starts_at = isoAt(ymd, s);
    const ends_at = d.mode === "resize" ? isoAt(ymd, e) : isoAt(ymd, s + (realLen > len ? realLen : len));
    commit(d.item, starts_at, ends_at);
  }

  function target(d: Drag) {
    if (d.mode === "resize") return { s: d.s0, e: Math.min(DAY, Math.max(d.s0 + 15, d.e0 + d.dMin)) };
    const len = d.e0 - d.s0;
    const s = Math.max(0, Math.min(DAY - len, d.s0 + d.dMin));
    return { s, e: s + len };
  }

  function commit(item: CalItem, starts_at: string, ends_at: string) {
    if (item.others > 0) setConfirm({ item, starts_at, ends_at });
    else apply(item, starts_at, ends_at);
  }

  function apply(item: CalItem, starts_at: string, ends_at: string, isUndo = false) {
    const key = `${item.kind}:${item.id}`;
    const before = { starts_at: item.starts_at, ends_at: item.ends_at };
    setOver((o) => ({ ...o, [key]: { starts_at, ends_at } }));
    setToast({ text: isUndo ? "Putting it back…" : "Moving…" });
    startTransition(async () => {
      const r = await moveCalendarItem({ kind: item.kind, id: item.id, starts_at, ends_at }).catch((err): MoveResult => ({ ok: false, message: `That didn't save: ${String(err?.message ?? err).slice(0, 120)}` }));
      if (r.ok) {
        setToast(isUndo ? { text: "Put back." } : { text: r.message, undo: () => apply({ ...item, starts_at, ends_at }, before.starts_at, before.ends_at, true) });
        router.refresh();
      } else {
        setOver((o) => {
          const n = { ...o };
          delete n[key];
          return n;
        });
        setToast({ text: r.message, martha: r.organiserOnly ? `Ask the organiser of "${item.title}" (${clock(minOf(item.starts_at))}) if we can move it to ${dayName(ymdOf(Date.parse(starts_at)), { weekday: "long" })} ${clock(minOf(starts_at))}. Draft the message for me.` : undefined });
      }
    });
  }

  useEffect(() => {
    if (!toast || toast.text.endsWith("…")) return;
    const t = window.setTimeout(() => setToast(null), toast.undo || toast.martha ? 9000 : 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const one = perDay.length === 1 ? perDay[0] : null;

  return (
    <div className="relative">
      {/* One day: a single compact row. Several: a column header per day. */}
      {shown.length === 1 && days.length > 1 && (
        <div className="mb-1.5 flex items-center gap-1 border-b border-line pb-1.5">
          <button type="button" aria-label="Previous day" disabled={offset === 0} onClick={() => setOffset((o) => Math.max(0, o - 1))} className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-hover disabled:opacity-30">
            <Icon.arrow size={13} className="rotate-180" />
          </button>
          <p className={`flex-1 text-center text-sm font-medium ${shown[0] === today ? "text-accent" : ""}`}>
            {dayName(shown[0], { weekday: "long", day: "numeric", month: "short" })}
            {shown[0] === today ? " · today" : ""}
          </p>
          <button type="button" aria-label="Next day" disabled={offset + 1 >= days.length} onClick={() => setOffset((o) => Math.min(days.length - 1, o + 1))} className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-hover disabled:opacity-30">
            <Icon.arrow size={13} />
          </button>
        </div>
      )}
      {shown.length > 1 && (
        <div className="flex items-end border-b border-line pb-1.5">
          <div className="flex shrink-0 items-center gap-0.5" style={{ width: GUTTER }}>
            {days.length > visible && (
              <>
                <button type="button" aria-label="Earlier days" disabled={offset === 0} onClick={() => setOffset((o) => Math.max(0, o - visible))} className="grid h-6 w-5 place-items-center rounded text-muted hover:bg-hover disabled:opacity-30">
                  <Icon.arrow size={12} className="rotate-180" />
                </button>
                <button type="button" aria-label="Later days" disabled={offset + visible >= days.length} onClick={() => setOffset((o) => Math.min(days.length - visible, o + visible))} className="grid h-6 w-5 place-items-center rounded text-muted hover:bg-hover disabled:opacity-30">
                  <Icon.arrow size={12} />
                </button>
              </>
            )}
          </div>
          {perDay.map((p) => (
            <div key={p.ymd} className="min-w-0 flex-1 px-1 text-center">
              <p className={`text-[10.5px] uppercase tracking-wide ${p.ymd === today ? "text-accent" : "text-muted"}`}>{dayName(p.ymd, { weekday: "short" })}</p>
              <p className={`mx-auto grid h-6 w-6 place-items-center rounded-full text-[13px] tabular-nums ${p.ymd === today ? "bg-accent text-white" : ""}`}>{dayName(p.ymd, { day: "numeric" })}</p>
              <p className={`truncate text-[10px] ${p.clash.size ? "text-bad" : "text-faint"}`} title="Meetings · free in work hours">
                {p.meetMin ? dur(p.meetMin) : "—"} · {dur(p.freeWork)} free{p.clash.size ? " · clash" : ""}
              </p>
            </div>
          ))}
        </div>
      )}

      {summary && one && (
        <p className="mb-2 text-[11px] text-muted">
          {one.meetMin ? `${dur(one.meetMin)} of meetings` : "No meetings"} · {dur(one.freeWork)} free in work hours
          {one.ymd >= today && one.longest >= 30 ? ` · longest free ${dur(one.longest)}` : ""}
          {one.clash.size ? <span className="text-bad"> · {one.clash.size} clashing</span> : null}
        </p>
      )}

      {/* All-day events. */}
      {perDay.some((p) => p.allDay.length) && (
        <div className="flex border-b border-line py-1">
          <div className="shrink-0 pr-1 text-right text-[10px] text-faint" style={{ width: GUTTER }}>all day</div>
          {perDay.map((p) => (
            <div key={p.ymd} className="min-w-0 flex-1 space-y-0.5 px-0.5">
              {p.allDay.map((i) => (
                <button key={i.id} type="button" onClick={() => setSelected(i)} className={`cal-block lane-${i.lane} block w-full truncate py-0.5 text-left text-[11px]`}>
                  {i.title}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}

      <div ref={scroller} className="relative overflow-y-auto overscroll-contain" style={{ height }} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}>
        <div ref={gridRef} className="relative select-none" style={{ height: px(DAY) + 12 }}>
          {/* Hour lines. */}
          {Array.from({ length: 25 }, (_, h) => (
            <div key={h} className="pointer-events-none absolute inset-x-0 flex items-start" style={{ top: px(h * 60) }}>
              <span className="shrink-0 -translate-y-1.5 pr-2 text-right text-[10px] tabular-nums text-faint" style={{ width: GUTTER }}>
                {h === 0 || h === 24 ? "" : h === 12 ? "12 pm" : h > 12 ? `${h - 12} pm` : `${h} am`}
              </span>
              <div className="h-px flex-1 bg-line" />
            </div>
          ))}
          {/* Work-hours tint, so the day's shape reads at a glance. */}
          <div className="pointer-events-none absolute right-0 bg-surface/60" style={{ left: GUTTER, top: px(workStart), height: px(workEnd - workStart) }} />

          <div className="absolute inset-y-0 right-0 flex" style={{ left: GUTTER }}>
            {perDay.map((p, di) => (
              <div key={p.ymd} className={`relative min-w-0 flex-1 ${di ? "border-l border-line" : ""}`}>
                {/* Free time worth using. */}
                {p.gaps.map((g) => (
                  <button
                    key={`${g.s}`}
                    type="button"
                    onClick={() =>
                      openMartha({
                        send: true,
                        prompt: `I have ${dur(g.e - g.s)} free ${p.ymd === today ? "today" : dayName(p.ymd, { weekday: "long" })} from ${clock(g.s)} to ${clock(g.e)}. What's the best use of it from my tasks and goals? Suggest one thing and put it on my calendar if I say yes.`,
                      })
                    }
                    className="group absolute inset-x-1 rounded-md border border-dashed border-transparent text-left transition hover:border-line hover:bg-raised/70"
                    style={{ top: px(g.s) + 2, height: px(g.e - g.s) - 4 }}
                    title="Ask Martha how to use this time"
                  >
                    <span className="absolute bottom-1 right-1.5 text-[10px] text-faint group-hover:text-muted">
                      {dur(g.e - g.s)} free<span className="hidden group-hover:inline"> · plan it</span>
                    </span>
                  </button>
                ))}

                {p.placed.map((it) => {
                  const dragging = drag?.active && `${drag.item.kind}:${drag.item.id}` === it.key;
                  const past = Date.parse(it.ends_at) < now;
                  const live = !past && Date.parse(it.starts_at) <= now;
                  const h = Math.max(16, px(it.e - it.s) - 2);
                  const tight = h < 34;
                  return (
                    <div
                      key={it.key}
                      role="button"
                      tabIndex={0}
                      aria-label={`${it.title}, ${clock(it.s)} to ${clock(it.e)}`}
                      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setSelected(it)}
                      onPointerDown={(e) => down(e, it, di, "move")}
                      onContextMenu={(e) => e.preventDefault()}
                      className={`cal-block lane-${it.lane} absolute overflow-hidden ${it.kind === "block" ? "draft" : ""} ${past || it.declined ? "opacity-50" : ""} ${live ? "ring-1 ring-[var(--lane)]" : ""} ${p.clash.has(it.key) ? "!border-l-bad" : ""} ${dragging ? "opacity-30" : ""} ${it.movable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"}`}
                      style={{ top: px(it.s) + 1, height: h, left: `calc(${(it.col / it.cols) * 100}% + ${it.col ? 2 : 0}px)`, width: `calc(${100 / it.cols}% - ${it.cols > 1 ? 2 : 3}px)`, WebkitTouchCallout: "none" }}
                    >
                      <p className={`truncate font-medium leading-tight ${tight ? "text-[11px]" : "text-[12px]"} ${it.declined ? "line-through" : ""}`}>
                        {!it.movable && <Icon.lock size={9} className="mr-0.5 inline -translate-y-px text-faint" />}
                        {it.title}
                        {tight && <span className="font-normal text-muted"> · {clock(it.s)}</span>}
                      </p>
                      {!tight && (
                        <p className="truncate text-[10.5px] text-muted">
                          {clock(it.s)}–{clock(it.e)}
                          {p.clash.has(it.key) ? <span className="text-bad"> · clash</span> : it.sub ? ` · ${it.sub}` : ""}
                        </p>
                      )}
                      {it.movable && <div onPointerDown={(e) => down(e, it, di, "resize")} className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize" aria-hidden />}
                    </div>
                  );
                })}

                {p.ymd === today && p.nowMin >= 0 && p.nowMin <= DAY && (
                  <div className="pointer-events-none absolute -left-[5px] right-0 z-10 flex items-center" style={{ top: px(p.nowMin) - 4 }}>
                    <span className="h-2 w-2 rounded-full bg-bad" />
                    <span className="h-[1.5px] flex-1 bg-bad" />
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* The block being dragged, at its new time. */}
          {drag?.active &&
            (() => {
              const { s, e } = target(drag);
              const di = drag.day0 + drag.dDay;
              return (
                <div className="pointer-events-none absolute z-20" style={{ left: `calc(${GUTTER}px + (100% - ${GUTTER}px) * ${di / shown.length})`, width: `calc((100% - ${GUTTER}px) / ${shown.length} - 3px)`, top: px(s) + 1, height: Math.max(16, px(e - s) - 2) }}>
                  <div className={`cal-block lane-${drag.item.lane} h-full shadow-lg ring-1 ring-[var(--lane)] ${drag.item.kind === "block" ? "draft bg-raised" : ""}`}>
                    <p className="truncate text-[12px] font-medium">{drag.item.title}</p>
                    <p className="text-[10.5px] font-medium tabular-nums">
                      {shown.length > 1 ? `${dayName(shown[di], { weekday: "short" })} ` : ""}
                      {clock(s)}–{clock(e)}
                    </p>
                  </div>
                </div>
              );
            })()}
        </div>
      </div>

      <p className="mt-1.5 text-[10.5px] text-faint">
        <span className="hidden sm:inline">Drag to move, drag the bottom edge to change length, click for details.</span>
        <span className="sm:hidden">Hold and drag to move. Tap for details.</span>
      </p>

      {toast && (
        <div className="fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md items-center gap-3 rounded-xl bg-ink px-3.5 py-2.5 text-[13px] text-bg shadow-xl lg:bottom-6" role="status">
          <span className="min-w-0 flex-1">{toast.text}</span>
          {toast.undo && (
            <button type="button" className="shrink-0 font-semibold underline" onClick={() => toast.undo?.()}>
              Undo
            </button>
          )}
          {toast.martha && (
            <button type="button" className="shrink-0 font-semibold underline" onClick={() => (openMartha({ prompt: toast.martha, send: true }), setToast(null))}>
              Ask them
            </button>
          )}
        </div>
      )}

      {confirm && (
        <div className="fixed inset-0 z-50 grid place-items-end bg-black/30 p-3 sm:place-items-center" onClick={() => setConfirm(null)}>
          <div className="card w-full max-w-sm p-4" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Confirm move">
            <p className="text-sm font-medium">Move &ldquo;{confirm.item.title}&rdquo;?</p>
            <p className="mt-1 text-[13px] text-muted">
              To {dayName(ymdOf(Date.parse(confirm.starts_at)), { weekday: "long" })} {clock(minOf(confirm.starts_at))}–{clock(minOf(confirm.ends_at))}.{" "}
              {confirm.item.others} {confirm.item.others === 1 ? "person gets" : "people get"} the update.
            </p>
            <div className="mt-3 flex justify-end gap-2">
              <button type="button" className="btn-quiet btn-sm" onClick={() => setConfirm(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  apply(confirm.item, confirm.starts_at, confirm.ends_at);
                  setConfirm(null);
                }}
              >
                Move and notify
              </button>
            </div>
          </div>
        </div>
      )}

      {selected && (
        <EventSheet
          item={selected}
          dayItems={all.filter((i) => !i.all_day && ymdOf(Date.parse(i.starts_at)) === ymdOf(Date.parse(selected.starts_at)))}
          now={now}
          load={loadInsight}
          onClose={() => setSelected(null)}
          onShift={(starts_at, ends_at) => {
            const it = selected;
            setSelected(null);
            commit(it, starts_at, ends_at);
          }}
        />
      )}
    </div>
  );
}

const minOf = (iso: string) => (Date.parse(iso) - dayStart(ymdOf(Date.parse(iso)))) / 60_000;
