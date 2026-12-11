"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { openMartha } from "@/components/martha/OpenMartha";
import { Icon } from "@/components/ui/icons";
import { clock, dur } from "@/lib/life/cal-layout";
import { eventInsight, type EventInsight } from "@/app/(app)/calendar/actions";
import type { CalItem } from "@/lib/life/calendar-items";

const dayStart = (iso: string) => Date.parse(`${new Date(Date.parse(iso) + 5.5 * 3600_000).toISOString().slice(0, 10)}T00:00:00+05:30`);
const minOf = (iso: string) => (Date.parse(iso) - dayStart(iso)) / 60_000;
const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" }).format(new Date(iso));
const plus = (iso: string, min: number) => new Date(Date.parse(iso) + min * 60_000).toISOString();
const RESP: Record<string, string> = { accepted: "going", declined: "declined", tentative: "maybe", needsAction: "no reply", tentativelyAccepted: "maybe", none: "no reply", notResponded: "no reply" };

/** Details for one calendar entry: invite, people, what's been said, plus quick shifts and Martha actions. */
export function EventSheet({ item, dayItems, now, load = eventInsight, onClose, onShift }: { item: CalItem; dayItems: CalItem[]; now: number; load?: (kind: CalItem["kind"], id: string) => Promise<EventInsight | null>; onClose: () => void; onShift: (starts_at: string, ends_at: string) => void }) {
  const [info, setInfo] = useState<EventInsight | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    load(item.kind, item.id)
      .then((r) => live && setInfo(r))
      .catch(() => live && setInfo(null));
    return () => {
      live = false;
    };
  }, [item.kind, item.id, load]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const s = Date.parse(item.starts_at);
  const e = Date.parse(item.ends_at);
  const len = Math.round((e - s) / 60_000);

  // Quick read of the day around it (no AI).
  const others = dayItems.filter((x) => !(x.kind === item.kind && x.id === item.id) && !x.declined);
  const clash = others.filter((x) => x.kind === "event" && Date.parse(x.starts_at) < e && Date.parse(x.ends_at) > s);
  const before = others.filter((x) => Date.parse(x.ends_at) <= s).sort((a, b) => Date.parse(b.ends_at) - Date.parse(a.ends_at))[0];
  const after = others.filter((x) => Date.parse(x.starts_at) >= e).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))[0];
  const hints: { text: string; tone?: "bad" | "warn" }[] = [];
  if (clash.length) hints.push({ text: `Clashes with ${clash.map((c) => `"${c.title}"`).join(", ")}`, tone: "bad" });
  if (before && s - Date.parse(before.ends_at) < 5 * 60_000) hints.push({ text: `Back-to-back after "${before.title}"`, tone: "warn" });
  if (after && Date.parse(after.starts_at) - e < 5 * 60_000) hints.push({ text: `Straight into "${after.title}"`, tone: "warn" });
  else if (s > now && after) hints.push({ text: `${dur((Date.parse(after.starts_at) - e) / 60_000)} free after, until "${after.title}"` });
  else if (s > now && !after) hints.push({ text: "Nothing after it today" });
  if (s > now && s - now < 3 * 3600_000) hints.push({ text: `Starts in ${dur(Math.round((s - now) / 60_000))}` });
  else if (s <= now && e > now) hints.push({ text: `On now, ${dur(Math.round((e - now) / 60_000))} left` });
  if (item.declined) hints.push({ text: "You declined this", tone: "warn" });

  const people = info?.attendees ?? [];
  const names = people.slice(0, 6).map((p) => p.known?.name ?? p.name ?? p.email).filter(Boolean).join(", ");
  const timeText = `${when(item.starts_at)}, ${clock(minOf(item.starts_at))}`;
  const ask = (prompt: string) => {
    onClose();
    openMartha({ prompt, send: true });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/25 sm:items-stretch sm:justify-end" onClick={onClose}>
      <aside
        role="dialog"
        aria-label={item.title}
        onClick={(ev) => ev.stopPropagation()}
        className={`lane-${item.lane} max-h-[85dvh] w-full overflow-y-auto rounded-t-2xl border border-line bg-raised p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-h-none sm:w-[400px] sm:rounded-none sm:border-y-0 sm:border-r-0`}
      >
        <div className="flex items-start gap-2">
          <span className="mt-1.5 h-3 w-3 shrink-0 rounded-sm" style={{ background: "var(--lane)", opacity: item.kind === "block" ? 0.5 : 1 }} />
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold leading-snug">{item.title}</h2>
            <p className="mt-0.5 text-[13px] text-muted">
              {item.all_day ? `${when(item.starts_at)} · all day` : `${timeText}–${clock(minOf(item.ends_at))} · ${dur(len)}`}
            </p>
            <p className="text-[12px] text-faint">{item.kind === "block" ? "Martha's plan block" : item.kind === "task" ? "Task time block" : [info?.account ?? item.account, info?.business ?? item.sub].filter(Boolean).join(" · ")}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-hover">
            <Icon.x size={15} />
          </button>
        </div>

        {hints.length > 0 && (
          <ul className="mt-3 space-y-1">
            {hints.map((h) => (
              <li key={h.text} className={`text-[12.5px] ${h.tone === "bad" ? "text-bad" : h.tone === "warn" ? "text-warn" : "text-muted"}`}>
                {h.text}
              </li>
            ))}
          </ul>
        )}

        <div className="mt-3 flex flex-wrap gap-1.5">
          {info?.joinUrl && (
            <a href={info.joinUrl} target="_blank" rel="noreferrer" className="btn btn-sm">
              Join
            </a>
          )}
          {item.kind !== "block" && (
            <button type="button" className="btn-quiet btn-sm" onClick={() => ask(`Prep me for "${item.title}" (${timeText}${names ? `, with ${names}` : ""}). Who they are, what we last discussed over email, Slack and meeting notes, anything open between us, and what I should get out of it. Keep it short.`)}>
              <Icon.spark size={13} /> Prep me
            </button>
          )}
          <button type="button" className="btn-quiet btn-sm" onClick={() => ask(`Find a better time for "${item.title}" (now ${timeText}) that keeps my focus time and gym intact${item.others ? ", and handle telling the others" : ""}. Suggest it first.`)}>
            Find a better time
          </button>
          {info?.openUrl && (
            <a href={info.openUrl} target="_blank" rel="noreferrer" className="btn-quiet btn-sm">
              Open in calendar
            </a>
          )}
        </div>

        {!item.all_day && (
          <div className="mt-3">
            {item.movable ? (
              <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
                <span className="text-muted">Shift</span>
                {[
                  { label: "−30m", d: -30 },
                  { label: "+30m", d: 30 },
                  { label: "+1h", d: 60 },
                  { label: "Tomorrow", d: 1440 },
                ].map((b) => (
                  <button key={b.label} type="button" className="rounded-md border border-line px-2 py-1 hover:bg-hover" onClick={() => onShift(plus(item.starts_at, b.d), plus(item.ends_at, b.d))}>
                    {b.label}
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-[12px] text-muted">
                <Icon.lock size={11} className="mr-1 inline -translate-y-px" />
                {info?.organiser ? `${info.organiser} organises this, so only they can move it.` : "Someone else organises this, so only they can move it."}{" "}
                <button type="button" className="underline" onClick={() => ask(`Draft a note to the organiser of "${item.title}" (${timeText}) asking to move it. Suggest two times when I'm free.`)}>
                  Ask them to move it
                </button>
              </p>
            )}
          </div>
        )}

        {info === undefined && (
          <div className="mt-4 space-y-2" aria-label="Loading details">
            <div className="h-3 w-2/3 animate-pulse rounded bg-hover" />
            <div className="h-3 w-1/2 animate-pulse rounded bg-hover" />
            <div className="h-3 w-3/5 animate-pulse rounded bg-hover" />
          </div>
        )}

        {info?.plan && (
          <Block title="Why it's here">
            {info.plan.reason && <p className="text-[13px] leading-relaxed">{info.plan.reason}</p>}
            {info.plan.outcome && <p className="mt-1 text-[12.5px] text-muted">Aim: {info.plan.outcome}</p>}
            {info.plan.tasks.length > 0 && (
              <ul className="mt-1.5 list-disc pl-4 text-[12.5px]">
                {info.plan.tasks.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            )}
            {info.plan.moved && <p className="mt-1.5 text-[12px] text-faint">{info.plan.moved}</p>}
          </Block>
        )}

        {info?.task && (
          <Block title="Task">
            <p className="text-[13px]">{info.task.title}</p>
            <div className="mt-1 flex gap-3 text-[12px]">
              <Link href={`/tasks?tab=mine#task-${info.task.id}`} className="text-muted underline" onClick={onClose}>
                In Haven
              </Link>
              {info.task.url && (
                <a href={info.task.url} target="_blank" rel="noreferrer" className="text-muted underline">
                  ClickUp
                </a>
              )}
            </div>
          </Block>
        )}

        {info?.location && !/^https?:/.test(info.location) && (
          <Block title="Where">
            <p className="text-[13px]">{info.location}</p>
          </Block>
        )}

        {people.length > 0 && (
          <Block title={`People · ${people.length}`}>
            <ul className="space-y-1">
              {people.map((p, i) => (
                <li key={`${p.email}-${i}`} className="flex items-baseline justify-between gap-2 text-[13px]">
                  <span className="min-w-0 truncate">
                    {p.known?.name ?? p.name ?? p.email}
                    {p.known?.role ? <span className="text-muted"> · {p.known.role}</span> : p.known?.business ? <span className="text-muted"> · {p.known.business}</span> : null}
                  </span>
                  <span className={`shrink-0 text-[11px] ${p.response === "declined" ? "text-bad" : p.response === "accepted" ? "text-good" : "text-faint"}`}>{RESP[p.response ?? ""] ?? ""}</span>
                </li>
              ))}
            </ul>
          </Block>
        )}

        {info && info.mail.length > 0 && (
          <Block title="Lately with them">
            <ul className="space-y-2">
              {info.mail.map((m) => (
                <li key={m.threadId}>
                  <Link href={`/inbox?thread=${m.threadId}`} onClick={onClose} className="block hover:underline">
                    <p className="truncate text-[13px] font-medium">{m.subject}</p>
                    {m.summary && <p className="line-clamp-2 text-[12px] text-muted">{m.summary}</p>}
                  </Link>
                </li>
              ))}
            </ul>
          </Block>
        )}

        {info?.notes && (
          <Block title={info.notes.at && Date.parse(info.notes.at) < s ? "Last time" : "Meeting notes"}>
            {info.notes.gist && <p className="line-clamp-5 text-[12.5px] leading-relaxed text-muted">{info.notes.gist}</p>}
            {info.notes.url && (
              <a href={info.notes.url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-[12px] underline">
                Open notes
              </a>
            )}
          </Block>
        )}

        {info?.description && (
          <Block title="Invite">
            <p className="line-clamp-[10] whitespace-pre-line text-[12.5px] leading-relaxed text-muted">{info.description}</p>
          </Block>
        )}

        {info === null && <p className="mt-4 text-[12px] text-muted">Couldn&apos;t load more details right now.</p>}
      </aside>
    </div>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-4 border-t border-line pt-3">
      <h3 className="label mb-1.5">{title}</h3>
      {children}
    </section>
  );
}
