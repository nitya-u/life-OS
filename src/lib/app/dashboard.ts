import "server-only";
import { after } from "next/server";
import { adminClient } from "../supabase/admin";
import { activeQuests, brief, businessPulse, doneByDay, healthDays, iAmWaitingOn, moneyMonth, myOpenTasks, partnerRequestsOpen, waitingOnMe, weekBalance } from "../life/data";
import { calendarItems } from "../life/calendar-items";
import { byHorizon } from "../life/horizon";
import { LANES } from "../life/lanes";
import { addDays, dayLabel, greeting, istInstant, minutesOfDayIST, ymdIST } from "../life/format";
import { BRIEF_STALE_MIN, refreshBriefIfStale } from "../life/triage";
import { dayStats, getProfile } from "../health/stats";

/**
 * The native app's Dashboard tab (12 Dec): the same picture as Home, as one JSON feed.
 * Martha's brief, today's calendar, what's on your plate, health, money, the week and the team.
 */
export type AppDashboard = {
  greeting: string;
  date: string;
  brief: { headline: string | null; focus: string | null; protect: string[]; asOf: string | null; refreshing: boolean } | null;
  vitals: { recovery: number | null; sleepHours: number | null; strain: number | null; scored: boolean };
  food: { kcal: number; kcalTarget: number; protein: number; proteinTarget: number };
  water: { ml: number; targetMl: number; glassMl: number };
  timeline: { id: string; title: string; start: string; end: string; lane: string; kind: string; sub: string | null }[];
  focus: { today: FocusTask[]; week: number; long: number };
  replies: { count: number; top: { id: string; title: string; who: string | null }[] };
  team: { count: number; top: { id: string; title: string; who: string | null; update: string | null }[] };
  money: { left: number; paidCount: number; dueCount: number; overdue: number; dueSoon: { id: string; name: string; amount: number; due: string; overdue: boolean }[] };
  week: { hasPlan: boolean; lanes: { lane: string; planned: number; actual: number; target: number | null }[] };
  quests: { id: string; title: string; progress: number; lane: string }[];
  done: { day: string; mine: number; team: number }[];
  businesses: { name: string; overdue: number; today: number; week: number; team: number; replies: number; status: string | null }[];
  requests: { count: number; first: string | null };
  drafts: number;
};

type FocusTask = { id: string; title: string; business: string | null; why: string };

const n = (v: unknown) => (v == null ? null : Number(v));
const r1 = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10);

export async function buildDashboard(): Promise<AppDashboard> {
  const d = adminClient();
  type DB = Parameters<typeof healthDays>[0];
  const dd = d as unknown as DB;
  const today = ymdIST();
  const [b, vitals, waiting, team, balance, quests, cash, requests, open, pulse, done, foodDays, cal, profile, water, drafts] = await Promise.all([
    brief(dd),
    healthDays(dd, 3),
    waitingOnMe(dd),
    iAmWaitingOn(dd),
    weekBalance(dd),
    activeQuests(dd),
    moneyMonth(dd),
    partnerRequestsOpen(dd),
    myOpenTasks(dd),
    businessPulse(dd),
    doneByDay(dd, 14),
    dayStats(d, today, today).catch(() => []),
    calendarItems(dd, today, addDays(today, 1)),
    getProfile(d),
    d.from("water_log").select("ml").gte("drank_at", istInstant(today, "00:00")),
    d.from("outbound_messages").select("id", { count: "exact", head: true }).eq("status", "draft"),
  ]);

  // Same staleness rule as Home: a brief over ~2.5 h old is rewritten in the background (9 AM-9 PM IST).
  const now = Date.now();
  const istMin = minutesOfDayIST(new Date(now).toISOString());
  const stale = b != null && now - new Date(b.created_at).getTime() > BRIEF_STALE_MIN * 60_000 && istMin >= 9 * 60 && istMin <= 21 * 60;
  if (stale) after(() => refreshBriefIfStale().catch((e) => console.error("brief refresh", e)));

  const v = vitals.find((x) => x.day === today) ?? null;
  const food = foodDays.find((x) => x.day === today) ?? null;
  const focus = byHorizon(open);
  const replies = waiting.filter((w) => w.kind === "reply");
  const waterMl = (water.data ?? []).reduce((s, r) => s + Number(r.ml ?? 0), 0);
  const unpaid = cash.checklist.filter((r) => !r.paid && r.personal && r.due);

  return {
    greeting: `${greeting()}, Nitya`,
    date: dayLabel(today),
    brief: b
      ? { headline: b.body.headline ?? null, focus: b.body.focus ?? null, protect: b.body.protect ?? [], asOf: b.body.as_of ?? b.created_at, refreshing: stale }
      : null,
    vitals: { recovery: n(v?.recovery_pct), sleepHours: r1(n(v?.sleep_hours)), strain: r1(n(v?.day_strain)), scored: v?.recovery_pct != null },
    food: {
      kcal: Math.round(food?.kcal_in ?? 0),
      kcalTarget: profile.calories_kcal ?? 2200,
      protein: Math.round(food?.protein_g ?? 0),
      proteinTarget: profile.protein_g ?? 140,
    },
    water: { ml: waterMl, targetMl: profile.water_ml, glassMl: 250 },
    timeline: cal
      .filter((c) => !c.all_day && c.kind !== "task")
      .map((c) => ({ id: c.id, title: c.title, start: c.starts_at, end: c.ends_at, lane: c.lane, kind: c.kind, sub: c.sub })),
    focus: {
      today: focus.today.slice(0, 8).map((t) => ({ id: t.id, title: t.title, business: t.business?.name ?? null, why: t.h.why })),
      week: focus.week.length,
      long: focus.long.length,
    },
    replies: { count: replies.length, top: replies.slice(0, 3).map((r) => ({ id: r.id, title: r.title, who: r.who })) },
    team: {
      count: team.length,
      top: team.slice(0, 4).map((t) => ({ id: t.id, title: t.title, who: t.assignee?.name ?? null, update: t.last_update_text ?? null })),
    },
    money: {
      left: cash.left,
      paidCount: cash.paidCount,
      dueCount: cash.dueCount,
      overdue: unpaid.filter((r) => r.due! <= today).length,
      dueSoon: unpaid
        .filter((r) => r.due! <= addDays(today, 7))
        .sort((a, b2) => (a.due ?? "").localeCompare(b2.due ?? ""))
        .slice(0, 4)
        .map((r) => ({ id: r.id, name: r.name, amount: Number(r.amount), due: r.due!, overdue: r.due! <= today })),
    },
    week: {
      hasPlan: !!balance.plan,
      lanes: LANES.map((l) => ({ lane: l, planned: r1(balance.planned[l]) ?? 0, actual: r1(balance.actual[l]) ?? 0, target: balance.target[l] ?? null })),
    },
    quests: quests.filter((q) => q.status === "active").slice(0, 4).map((q) => ({ id: q.id, title: q.title, progress: Number(q.progress ?? 0), lane: q.lane })),
    done,
    businesses: pulse.map((p) => ({ name: p.name, overdue: p.overdue, today: p.today, week: p.week, team: p.team, replies: p.replies, status: p.status })),
    requests: { count: requests.length, first: requests[0]?.body ?? null },
    drafts: drafts.count ?? 0,
  };
}
