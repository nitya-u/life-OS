import { Suspense } from "react";
import { Drafts } from "@/components/life/Drafts";
import Link from "next/link";
import { Loading } from "@/components/Loading";
import { PageHeader, Section, Empty } from "@/components/ui/Page";
import { Ring } from "@/components/ui/Ring";
import { Icon } from "@/components/ui/icons";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { BalanceBars, DayList, QuestList, SuggestionList, WaitingList } from "@/components/life/blocks";
import { activeQuests, brief, compass, db, eventLane, healthDays, latestPlan, moneyMonth, partnerRequestsOpen, suggestions, todayEvents, waitingOnMe, weekBalance } from "@/lib/life/data";
import { dayLabel, greeting, money, nowMs, weekStartIST, ymdIST } from "@/lib/life/format";
import { refreshBrief } from "./life-actions";

async function HomeContent() {
  const d = await db();
  const today = ymdIST();
  const [b, health, waiting, events, balance, quests, sugg, cash, c, requests, plan, { data: drafts }] = await Promise.all([
    brief(d),
    healthDays(d, 7),
    waitingOnMe(d),
    todayEvents(d),
    weekBalance(d),
    activeQuests(d),
    suggestions(d, 3),
    moneyMonth(d),
    compass(d),
    partnerRequestsOpen(d),
    latestPlan(d, weekStartIST()),
    d.from("outbound_messages").select("id, channel, to_label, body, created_at").eq("status", "draft").order("created_at", { ascending: false }).limit(10),
  ]);
  const h = health.at(-1);
  const todayHealth = h?.day === today ? h : null;
  const now = nowMs();
  const blocks = (plan?.blocks ?? []).filter((x) => ymdIST(new Date(x.starts_at)) === today);
  const mine = new Set(blocks.map((x) => x.google_event_id).filter(Boolean));
  const upcoming = [
    ...events.filter((e) => !e.all_day && !mine.has(e.external_id)).map((e) => ({ id: e.id, starts_at: e.starts_at, ends_at: e.ends_at, title: e.title ?? "(busy)", lane: eventLane(e.kind), kind: "event" as const, sub: e.business })),
    ...blocks.map((x) => ({ id: x.id, starts_at: x.starts_at, ends_at: x.ends_at, title: x.title, lane: x.lane, kind: "block" as const, sub: "planned" })),
  ]
    .filter((x) => new Date(x.ends_at).getTime() > now)
    .sort((a, b2) => a.starts_at.localeCompare(b2.starts_at))
    .slice(0, 5);
  const onboarded = c?.onboarding_step === "done";

  return (
    <>
      <PageHeader
        title={`${greeting()}, Nitya`}
        sub={dayLabel(today)}
        right={
          <OpenMartha className="btn-quiet" prompt="What should I focus on right now?" send>
            <Icon.spark size={15} /> What now?
          </OpenMartha>
        }
      />

      {!onboarded && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4">
          <div>
            <p className="text-sm font-medium">Let&apos;s start with what you want</p>
            <p className="text-sm text-muted">A 20-minute chat with Martha about your goals, so everything else in Haven can be planned around them.</p>
          </div>
          <OpenMartha className="btn" mode="discovery" prompt="Let's do goal discovery." send>
            Start goal discovery
          </OpenMartha>
        </div>
      )}

      {!!drafts?.length && (
        <Section title={`Ready to send · ${drafts.length}`} className="mb-4">
          <Drafts drafts={drafts} />
        </Section>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Brief + energy, then the rest of today: one card, no dead space */}
        <section className="card flex flex-col lg:col-span-2">
          <div className="flex items-start gap-5">
            <Ring value={todayHealth?.recovery_pct ?? null} size={104} stroke={9} sub="recovery" />
            <div className="min-w-0 flex-1">
              <p className="label">From Martha</p>
              {b ? (
                <>
                  <p className="mt-1 text-[17px] leading-snug">{b.body.headline}</p>
                  {b.body.focus && (
                    <p className="mt-2 text-sm text-muted">
                      <span className="text-ink">Focus:</span> {b.body.focus}
                    </p>
                  )}
                  {!!b.body.protect?.length && (
                    <p className="mt-1 text-sm text-muted">
                      <span className="text-ink">Protected:</span> {b.body.protect.join(" · ")}
                    </p>
                  )}
                  {b.body.note && <p className="mt-1 text-sm text-warn">{b.body.note}</p>}
                </>
              ) : (
                <div className="mt-1">
                  <p className="text-sm text-muted">Your brief lands here at 7:45 AM.</p>
                  <form action={refreshBrief} className="mt-2">
                    <button className="btn-quiet btn-sm">Write today&apos;s brief now</button>
                  </form>
                </div>
              )}
              <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-xs text-muted">
                <span>
                  Sleep <span className="big text-sm text-ink">{todayHealth?.sleep_hours ? `${Math.round(todayHealth.sleep_hours * 10) / 10}h` : "—"}</span>
                </span>
                <span>
                  Strain <span className="big text-sm text-ink">{h?.day_strain ?? "—"}</span>
                </span>
                <span>
                  HRV <span className="big text-sm text-ink">{todayHealth?.hrv_ms ? Math.round(todayHealth.hrv_ms) : "—"}</span>
                </span>
              </div>
            </div>
          </div>
          <div className="mt-4 flex-1 border-t border-line pt-3">
            <div className="mb-2 flex items-center justify-between">
              <p className="label">Up next</p>
              <Link href="/week" className="text-xs text-muted hover:text-ink">
                Week →
              </Link>
            </div>
            <DayList items={upcoming.slice(0, 5)} empty="Nothing else today." />
          </div>
        </section>

        <Section title={`Waiting on you · ${waiting.length}`} right={<Link href="/today" className="text-xs text-muted hover:text-ink">Today →</Link>}>
          <WaitingList items={waiting} limit={5} />
        </Section>

        <Section title="This week's balance" right={<Link href="/week" className="text-xs text-muted hover:text-ink">Plan →</Link>}>
          <BalanceBars planned={balance.planned} actual={balance.actual} target={balance.target} />
          {!balance.plan && (
            <p className="mt-3 text-xs text-muted">
              No plan yet this week.{" "}
              <Link href="/week" className="underline">
                Ask Martha to draft one
              </Link>
            </p>
          )}
        </Section>

        <Section title="Quests" right={<Link href="/goals" className="text-xs text-muted hover:text-ink">Goals →</Link>}>
          <QuestList quests={quests} compact />
        </Section>

        <Section title="Money this month" right={<Link href="/money" className="text-xs text-muted hover:text-ink">Money →</Link>}>
          {cash.income || cash.fixed || cash.variable ? (
            <div className="grid grid-cols-3 gap-2">
              {[
                ["In", cash.income],
                ["Out", cash.fixed + cash.variable],
                ["Left", cash.left],
              ].map(([k, v]) => (
                <div key={k as string}>
                  <p className="label">{k}</p>
                  <p className={`big text-xl ${k === "Left" && (v as number) < 0 ? "text-bad" : ""}`}>{money(v as number, "INR", true)}</p>
                </div>
              ))}
            </div>
          ) : (
            <Empty>Add your fixed costs and income on the Money page, or just tell Martha.</Empty>
          )}
        </Section>

        <Section title="Hand these off?" className="lg:col-span-2" right={<Link href="/delegate" className="text-xs text-muted hover:text-ink">All →</Link>}>
          <SuggestionList items={sugg} empty="Martha will suggest tasks to delegate as she learns your team." />
        </Section>

        {requests.length > 0 && (
          <Section title="From your wife" right={<Link href="/household" className="text-xs text-muted hover:text-ink">Household →</Link>}>
            <ul>
              {requests.slice(0, 4).map((r) => (
                <li key={r.id} className="row text-sm">
                  <Icon.heart size={14} className="text-family" />
                  <span className="min-w-0 flex-1 truncate">{r.body}</span>
                  <span className="chip">{r.status}</span>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    </>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<Loading />}>
      <HomeContent />
    </Suspense>
  );
}
