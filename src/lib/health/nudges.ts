import "server-only";
import { adminClient } from "../supabase/admin";
import { getState, setState } from "../connectors/store";
import { minutesOfDayIST, ymdIST } from "../life/format";
import { dayBounds, getProfile } from "./stats";
import { sendPush } from "./push";

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};
const litres = (ml: number) => `${Math.round(ml / 100) / 10} L`;

/**
 * Water reminder, checked every 15 minutes (Nitya, 11 Dec: "more aggressively"). Inside his waking
 * window it nudges every `every_min` (default 45) unless he drank in the last 30 minutes, and every
 * 30 minutes when he's well behind pace. During a gym session it asks for a sip every 20 minutes.
 */
export async function waterNudge(now = new Date()) {
  const db = adminClient();
  const p = await getProfile(db);
  if (!p.water_reminders) return { skipped: "off" };
  const nowMin = minutesOfDayIST(now.toISOString());
  const from = toMin(p.water_window.from);
  const to = toMin(p.water_window.to);
  if (nowMin < from || nowMin > to) return { skipped: "outside window" };

  const { start, end } = dayBounds(ymdIST(now));
  const [last, { data: logs }, { data: training }] = await Promise.all([
    getState<{ at: number }>("health.water.last"),
    db.from("water_log").select("drank_at, ml").gte("drank_at", start).lt("drank_at", end).order("drank_at", { ascending: false }),
    db.from("training_sessions").select("id").eq("status", "active").maybeSingle(),
  ]);
  const drank = (logs ?? []).reduce((s, l) => s + l.ml, 0);
  const lastDrink = logs?.[0] ? new Date(logs[0].drank_at).getTime() : 0;
  const target = p.water_ml || 3500;
  const sinceDrink = now.getTime() - lastDrink;
  const sinceNudge = now.getTime() - (last?.at ?? 0);
  const pace = Math.round((target * (nowMin - from)) / Math.max(60, to - from));
  const behindBy = pace - drank;

  let every = Math.min(90, Math.max(30, p.water_window.every_min || 45));
  if (behindBy > 500) every = 30; // well behind: every half hour until he catches up
  if (training) every = 20; // sweating: a sip between sets
  if (drank >= target && !training) return { skipped: "target met" };
  if (sinceDrink < Math.min(30, every) * 60_000) return { skipped: "drank recently" };
  if (sinceNudge < (every - 3) * 60_000) return { skipped: "too soon" };

  const left = Math.max(0, target - drank);
  const body = training
    ? `Sip some water between sets. ${litres(drank)} of ${litres(target)} today.`
    : !drank
      ? `Nothing logged yet today. Start with a glass: ${litres(target)} is the goal.`
      : behindBy > 500
        ? `${litres(drank)} of ${litres(target)}: you're about ${litres(behindBy)} behind. Drink a full glass now.`
        : `${litres(drank)} of ${litres(target)} so far. A glass now? Tap to log it.`;
  const r = await sendPush({
    title: training ? "Water break" : left < 800 ? "Almost there on water" : behindBy > 500 ? "You're behind on water" : "Water check",
    body,
    url: training ? "/health/train" : "/health?water=250",
    tag: "water",
    category: "water",
    actions: [
      { action: "water-250", title: "Drank a glass" },
      { action: "water-500", title: "Drank 500 ml" },
    ],
  });
  if (r.sent) await setState("health.water.last", { at: now.getTime() });
  return { drank, target, pace, every, training: !!training, ...r };
}
