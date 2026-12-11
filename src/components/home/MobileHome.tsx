import Link from "next/link";
import { Drafts } from "@/components/life/Drafts";
import { Icon } from "@/components/ui/icons";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { NestedRings, recoveryBand, sleepBand, strainWord, type VitalDay } from "@/components/health/Vitals";
import { fmtTime } from "@/lib/time";
import { nowMs, since } from "@/lib/life/format";
import type { WaitingItem } from "@/lib/life/data";
import type { ComponentProps } from "react";

type Brief = { body: { headline?: string; focus?: string; protect?: string[]; note?: string } } | null;
type Upcoming = { id: string; starts_at: string; ends_at: string; title: string; lane: string; kind: "event" | "block"; sub?: string | null };
type Tile = { href: string; label: string; value: React.ReactNode; sub?: React.ReactNode; bar?: { pct: number; color: string } };

/**
 * The phone landing: one glance, not a scroll. Body rings, Martha in two lines,
 * what's next, who's waiting, then a swipeable row of small tiles for everything else.
 */
export function MobileHome({
  greeting,
  date,
  today,
  lastScored,
  brief,
  upcoming,
  waiting,
  tiles,
  drafts,
  onboarded,
  refreshBrief,
}: {
  greeting: string;
  date: string;
  today: VitalDay | null;
  lastScored: VitalDay | null;
  brief: Brief;
  upcoming: Upcoming[];
  waiting: WaitingItem[];
  tiles: Tile[];
  drafts: ComponentProps<typeof Drafts>["drafts"];
  onboarded: boolean;
  refreshBrief: () => Promise<void>;
}) {
  const rec = today?.recovery_pct ?? null;
  const band = recoveryBand(rec);
  const sleepPct = today?.sleep_performance_pct ?? null;
  const strain = today?.day_strain ?? null;
  const now = nowMs();
  const next = upcoming.slice(0, 3);
  const b = brief?.body;
  const more = !!(b?.focus || b?.protect?.length || b?.note);

  return (
    <div className="space-y-3">
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-xl font-semibold tracking-tight">{greeting}</h1>
          <p className="text-xs text-muted">{date}</p>
        </div>
        <OpenMartha className="btn-quiet btn-sm h-8 shrink-0 rounded-full px-3" prompt="What should I focus on right now?" send>
          <Icon.spark size={13} /> What now?
        </OpenMartha>
      </header>

      {/* Body at a glance: three rings in one, tap for the detail */}
      <Link href="/health" className="card flex items-center gap-4 p-3.5" aria-label="Open Health">
        <NestedRings
          size={96}
          stroke={10}
          rings={[
            { value: rec, max: 100, color: band.color === "var(--faint)" ? "var(--faint)" : band.color, label: "Recovery" },
            { value: sleepPct, max: 100, color: "var(--sleep)", label: "Sleep" },
            { value: strain, max: 21, color: "var(--strain)", label: "Strain" },
          ]}
        />
        <dl className="min-w-0 flex-1 space-y-1.5 text-sm">
          <div className="flex items-baseline justify-between gap-2">
            <dt className="flex items-center gap-1.5 text-muted">
              <span className="dot" style={{ background: band.color }} /> Recovery
            </dt>
            <dd className="big text-right">
              {rec != null ? `${rec}%` : lastScored?.recovery_pct != null ? <span className="text-xs font-normal text-muted">pending · yday {lastScored.recovery_pct}%</span> : "—"}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <dt className="flex items-center gap-1.5 text-muted">
              <span className="dot" style={{ background: "var(--sleep)" }} /> Sleep
            </dt>
            <dd className="big text-right">
              {today?.sleep_hours != null ? `${Math.round(today.sleep_hours * 10) / 10}h` : "—"}
              {sleepPct != null && <span className="ml-1 text-xs font-normal text-muted">{sleepPct}%</span>}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <dt className="flex items-center gap-1.5 text-muted">
              <span className="dot" style={{ background: "var(--strain)" }} /> Strain
            </dt>
            <dd className="big text-right">
              {strain != null ? strain.toFixed(1) : "—"}
              {strain != null && <span className="ml-1 text-xs font-normal text-muted">{strainWord(strain)}</span>}
            </dd>
          </div>
          <p className="truncate pt-0.5 text-[11px]" style={{ color: rec != null ? band.color : "var(--muted)" }}>
            {rec != null ? band.word : "Not scored yet"}
            {sleepPct != null && <span className="text-muted"> · sleep {sleepBand(sleepPct).word.toLowerCase()}</span>}
          </p>
        </dl>
        <Icon.arrow size={16} className="shrink-0 text-faint" />
      </Link>

      {/* Martha's brief: two lines, tap to read the rest */}
      <section className="card p-3.5">
        {b?.headline ? (
          <details className="group">
            <summary className="flex cursor-pointer list-none items-start gap-2 [&::-webkit-details-marker]:hidden">
              <Icon.spark size={14} className="mt-[3px] shrink-0 text-muted" />
              <p className="min-w-0 flex-1 text-[15px] leading-snug line-clamp-2 group-open:line-clamp-none">{b.headline}</p>
              {more && <span className="mt-[3px] shrink-0 text-[11px] text-muted group-open:hidden">More</span>}
            </summary>
            {more && (
              <div className="mt-2 space-y-1 pl-[22px] text-sm text-muted">
                {b.focus && (
                  <p>
                    <span className="text-ink">Focus:</span> {b.focus}
                  </p>
                )}
                {!!b.protect?.length && (
                  <p>
                    <span className="text-ink">Protected:</span> {b.protect.join(" · ")}
                  </p>
                )}
                {b.note && <p className="text-warn">{b.note}</p>}
              </div>
            )}
          </details>
        ) : (
          <form action={refreshBrief} className="flex items-center justify-between gap-2">
            <p className="text-sm text-muted">Martha&apos;s brief lands at 7:45 AM.</p>
            <button className="btn-quiet btn-sm shrink-0">Write it now</button>
          </form>
        )}
      </section>

      {!onboarded && (
        <OpenMartha className="card flex w-full items-center justify-between gap-2 p-3.5 text-left text-sm" mode="discovery" prompt="Let's do goal discovery." send>
          <span>
            <span className="font-medium">Tell Martha your goals</span>
            <span className="block text-xs text-muted">20 minutes, then everything plans around them</span>
          </span>
          <Icon.arrow size={16} className="shrink-0 text-faint" />
        </OpenMartha>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {/* Next on the calendar */}
        <section className="card p-3.5">
          <div className="mb-1.5 flex items-center justify-between">
            <h2 className="label">Up next</h2>
            <Link href="/calendar?view=day" className="text-xs text-muted">
              Calendar →
            </Link>
          </div>
          {next.length ? (
            <ol>
              {next.map((i) => {
                const live = new Date(i.starts_at).getTime() <= now;
                return (
                  <li key={`${i.kind}-${i.id}`} className={`row py-1.5 lane-${i.lane}`}>
                    <span className={`w-[60px] shrink-0 whitespace-nowrap text-[12px] tabular-nums ${live ? "font-semibold text-ink" : "text-muted"}`}>{live ? "Now" : fmtTime(i.starts_at)}</span>
                    <span className="h-4 w-[3px] shrink-0 rounded-full" style={{ background: "var(--lane)" }} />
                    <span className={`min-w-0 flex-1 truncate text-sm ${i.kind === "block" ? "text-muted" : ""}`}>{i.title}</span>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="py-1 text-sm text-muted">Nothing else today.</p>
          )}
        </section>

        {/* Who is waiting on Nitya */}
        <section className="card p-3.5">
          <div className="mb-1.5 flex items-center justify-between">
            <h2 className="label">Waiting on you · {waiting.length}</h2>
            <Link href="/tasks" className="text-xs text-muted">
              All →
            </Link>
          </div>
          {waiting.length ? (
            <ul>
              {waiting.slice(0, 3).map((w) => (
                <li key={`${w.kind}-${w.id}`}>
                  <Link href={w.href} className="row py-1.5">
                    <span className="text-muted">{w.kind === "reply" ? <Icon.inbox size={14} /> : <Icon.check size={14} />}</span>
                    <span className="min-w-0 flex-1 truncate text-sm">{w.title}</span>
                    <span className={`shrink-0 text-[11px] tabular-nums ${w.since && now - new Date(w.since).getTime() > 2 * 86_400_000 ? "text-warn" : "text-muted"}`}>{since(w.since)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-1 text-sm text-muted">Nobody is waiting on you.</p>
          )}
        </section>
      </div>

      {!!drafts?.length && (
        <details className="card group p-3.5">
          <summary className="flex cursor-pointer list-none items-center justify-between [&::-webkit-details-marker]:hidden">
            <span className="label">Ready to send · {drafts.length}</span>
            <span className="text-xs text-muted group-open:hidden">Review</span>
          </summary>
          <div className="mt-2">
            <Drafts drafts={drafts} />
          </div>
        </details>
      )}

      {/* Everything else: a swipeable row of small tiles */}
      <div className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-2 overflow-x-auto scroll-px-4 px-4 pb-1">
        {tiles.map((t) => (
          <Link key={t.label} href={t.href} className="card flex w-[140px] shrink-0 snap-start flex-col gap-1 p-3">
            <span className="label">{t.label}</span>
            <span className="big text-lg leading-tight">{t.value}</span>
            {t.bar && (
              <span className="h-1 overflow-hidden rounded-full bg-line">
                <span className="block h-full rounded-full" style={{ width: `${Math.min(100, Math.max(0, t.bar.pct))}%`, background: t.bar.color }} />
              </span>
            )}
            {t.sub && <span className="truncate text-[11px] text-muted">{t.sub}</span>}
          </Link>
        ))}
      </div>
    </div>
  );
}

