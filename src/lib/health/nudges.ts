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
 * Water reminder, run every 30 minutes. Sends one when Nitya is inside his waking window,
 * the last reminder was at least `every_min` ago, he hasn't logged water in the last hour,
 * and he is behind the even pace toward his daily target.
 */
export async function waterNudge(now = new Date()) {
  const db = adminClient();
  const p = await getProfile(db);
  if (!p.water_reminders) return { skipped: "off" };
  const nowMin = minutesOfDayIST(now.toISOString());
  const from = toMin(p.water_window.from);
  const to = toMin(p.water_window.to);
  if (nowMin < from || nowMin > to) return { skipped: "outside window" };

  const last = await getState<{ at: number }>("health.water.last");
  const every = Math.max(45, p.water_window.every_min || 90);
  if (last && now.getTime() - last.at < (every - 5) * 60_000) return { skipped: "too soon" };

  const { start, end } = dayBounds(ymdIST(now));
  const { data: logs } = await db.from("water_log").select("drank_at, ml").gte("drank_at", start).lt("drank_at", end).order("drank_at", { ascending: false });
  const drank = (logs ?? []).reduce((s, l) => s + l.ml, 0);
  const lastDrink = logs?.[0] ? new Date(logs[0].drank_at).getTime() : 0;
  if (now.getTime() - lastDrink < 60 * 60_000) return { skipped: "drank recently" };
  const target = p.water_ml || 3500;
  if (drank >= target) return { skipped: "target met" };
  const pace = Math.round((target * (nowMin - from)) / Math.max(60, to - from));
  // Nudge when behind pace, or at least every other slot so a quiet day still gets reminders.
  const behind = drank < pace - 150;
  const longGap = now.getTime() - Math.max(lastDrink, last?.at ?? 0) > 2 * every * 60_000;
  if (!behind && !longGap) return { skipped: "on pace" };

  const left = target - drank;
  const body = drank
    ? `${litres(drank)} of ${litres(target)} so far${behind ? `, a little behind` : ""}. A glass now? Tap to log it.`
    : `Nothing logged yet today. Start with a glass: ${litres(target)} is the goal.`;
  const r = await sendPush({
    title: left < 800 ? "Almost there on water" : "Water check",
    body,
    url: "/health?water=250",
    tag: "water",
    actions: [
      { action: "water-250", title: "Drank a glass" },
      { action: "water-500", title: "Drank 500 ml" },
    ],
  });
  if (r.sent) await setState("health.water.last", { at: now.getTime() });
  return { drank, target, pace, ...r };
}
