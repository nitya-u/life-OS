import { Suspense } from "react";
import { Loading } from "@/components/Loading";
import { pickToday } from "@/components/health/Vitals";
import { CommandCentre, type CommandCentreProps } from "@/components/home/CommandCentre";
import { byHorizon } from "@/lib/life/horizon";
import { BRIEF_STALE_MIN, refreshBriefIfStale } from "@/lib/life/triage";
import { dayStats } from "@/lib/health/stats";
import { after } from "next/server";
import { activeQuests, brief, businessPulse, doneByDay, iAmWaitingOn, myOpenTasks, compass, db, eventLane, healthDays, latestPlan, moneyMonth, partnerRequestsOpen, suggestions, todayEvents, waitingOnMe, weekBalance } from "@/lib/life/data";
import { addDays, dayLabel, greeting, minutesOfDayIST, money, nowMs, weekStartIST, ymdIST } from "@/lib/life/format";
import { refreshBrief, refreshBriefNow } from "./life-actions";
import { MobileHome } from "@/components/home/MobileHome";
import { calendarItems, workHours } from "@/lib/life/calendar-items";
import { getProfile } from "@/lib/health/stats";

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
    d.from("outbound_messages").select("id, channel, to_label, to_emails, cc_emails, body, created_at").eq("status", "draft").order("created_at", { ascending: false }).limit(10),
  ]);
  const [{ data: water }, profile, open, team, pulse, done, foodDays, calItems, hours] = await Promise.all([
    d.from("water_log").select("ml").gte("drank_at", new Date(`${today}T00:00:00+05:30`).toISOString()),
    getProfile(d),
    myOpenTasks(d),
    iAmWaitingOn(d),
    businessPulse(d),
    doneByDay(d, 14),
    dayStats(d, today, today).catch(() => []),
    calendarItems(d, today, addDays(today, 1)),
    workHours(d),
  ]);
  const food = foodDays.find((x) => x.day === today) ?? null;
  const focus = byHorizon(open);
  // Martha's brief is rewritten for the rest of the day once it's a couple of hours old.
  const briefAt = b ? new Date(b.created_at).getTime() : null;
  const istMin = minutesOfDayIST(new Date(nowMs()).toISOString());
  const briefStale = briefAt != null && nowMs() - briefAt > BRIEF_STALE_MIN * 60_000 && istMin >= 9 * 60 && istMin <= 21 * 60;
  if (briefStale) after(() => refreshBriefIfStale().catch((e) => console.error("brief refresh", e)));
  const waterMl = (water ?? []).reduce((s, w) => s + Number(w.ml ?? 0), 0);
  // Ring, stats and Martha's brief all read this one record (today's Whoop cycle).
  const vit = pickToday(health, today);
  const now = nowMs();
  const blocks = (plan?.blocks ?? []).filter((x) => ymdIST(new Date(x.starts_at)) === today);
  const mine = new Set(blocks.map((x) => x.google_event_id).filter(Boolean));
  const upcoming = [
    ...events.filter((e) => !e.all_day && !mine.has(e.external_id)).map((e) => ({ id: e.id, starts_at: e.starts_at, ends_at: e.ends_at, title: e.title ?? "(busy)", lane: eventLane(e.kind), kind: "event" as const, sub: e.business })),
    ...blocks.map((x) => ({ id: x.id, starts_at: x.starts_at, ends_at: x.ends_at, title: x.title, lane: x.lane, kind: "block" as const, sub: x.moved_note ? "planned · moved" : "planned" })),
  ]
    .filter((x) => new Date(x.ends_at).getTime() > now)
    .sort((a, b2) => a.starts_at.localeCompare(b2.starts_at))
    .slice(0, 5);
  const onboarded = c?.onboarding_step === "done";
  const dayTimeline = [
    ...events.filter((e) => !e.all_day && !mine.has(e.external_id)).map((e) => ({ id: e.id, starts_at: e.starts_at, ends_at: e.ends_at, title: e.title ?? "(busy)", lane: eventLane(e.kind), kind: "event" as const, sub: e.business })),
    ...blocks.map((x) => ({ id: x.id, starts_at: x.starts_at, ends_at: x.ends_at, title: x.title, lane: x.lane, kind: "block" as const, sub: x.moved_note ? "planned · moved" : "planned" })),
  ].sort((a, b2) => a.starts_at.localeCompare(b2.starts_at));

  // Phone tiles: the rest of life in one swipe.
  const overdue = cash.checklist.filter((r) => !r.paid && r.personal && r.due && r.due <= today).length;
  const plannedH = Object.values(balance.planned).reduce((s, v) => s + v, 0);
  const actualH = Object.values(balance.actual).reduce((s, v) => s + v, 0);
  const tiles = [
    { href: "/health", label: "Water", value: `${(waterMl / 1000).toFixed(1)} L`, sub: `of ${(profile.water_ml / 1000).toFixed(1)} L`, bar: { pct: (waterMl / profile.water_ml) * 100, color: "var(--strain)" } },
    {
      href: "/money",
      label: "Fixed costs",
      value: cash.dueCount ? `${cash.paidCount}/${cash.dueCount} paid` : "—",
      sub: overdue ? <span className="text-warn">{overdue} due now</span> : cash.dueCount ? `${money(cash.left, "INR", true)} left this month` : "Add on Money",
      bar: cash.dueCount ? { pct: (cash.paidCount / cash.dueCount) * 100, color: "var(--good)" } : undefined,
    },
    { href: "/tasks?cal=week", label: "This week", value: balance.plan ? `${Math.round(actualH)}h` : "No plan", sub: balance.plan ? `of ${Math.round(plannedH)}h planned` : "Ask Martha to draft", bar: balance.plan && plannedH ? { pct: (actualH / plannedH) * 100, color: "var(--goal)" } : undefined },
    { href: "/goals", label: "Quests", value: quests.length ? `${quests.length} active` : "None yet", sub: quests[0]?.title ?? "Set with Martha" },
    { href: "/tasks?tab=team", label: "Hand off", value: sugg.length ? `${sugg.length} ideas` : "—", sub: sugg[0]?.tasks?.title ?? "Martha is learning" },
    ...(requests.length ? [{ href: "/life", label: "From Aishu", value: `${requests.length} open`, sub: requests[0]?.body }] : []),
  ];

  return (
    <>
      <div className="lg:hidden">
        <MobileHome
          greeting={`${greeting()}, Nitya`}
          date={dayLabel(today)}
          today={vit.row}
          lastScored={vit.lastScored}
          brief={b}
          upcoming={upcoming}
          waiting={waiting}
          tiles={tiles}
          drafts={drafts ?? []}
          onboarded={onboarded}
          refreshBrief={refreshBrief}
        />
      </div>
      <div className="hidden lg:block">
        <CommandCentre
          greeting={`${greeting()}, Nitya`}
          date={dayLabel(today)}
          now={now}
          brief={b}
          briefRefreshing={briefStale}
          refreshBrief={refreshBriefNow}
          health={health}
          today={today}
          vit={vit}
          food={{
            kcal: food?.kcal_in ?? 0,
            kcalGoal: profile.calories_kcal ?? 2200,
            protein: food?.protein_g ?? 0,
            proteinGoal: profile.protein_g ?? 140,
            waterMl,
            waterGoal: profile.water_ml,
            meals: food?.meals ?? 0,
          }}
          timeline={dayTimeline}
          calendar={{ items: calItems, workStart: hours.start, workEnd: hours.end }}
          focus={focus}
          replies={waiting.filter((w) => w.kind === "reply")}
          team={team}
          pulse={pulse}
          cash={{ ...cash, overdue, dueSoon: cash.checklist.filter((r) => !r.paid && r.personal && r.due && r.due <= addDays(today, 7)).sort((a, b2) => (a.due ?? "").localeCompare(b2.due ?? "")).map((r) => ({ id: r.id, name: r.name, amount: r.amount, currency: r.currency, due: r.due!, overdue: r.due! <= today })), goals: cash.goals as CommandCentreProps["cash"]["goals"], byCategory: cash.byCategory }}
          balance={{ planned: balance.planned, actual: balance.actual, target: balance.target, hasPlan: !!balance.plan }}
          done={done}
          quests={quests}
          suggestions={sugg}
          drafts={drafts ?? []}
          requests={requests}
          onboarded={onboarded}
        />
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
