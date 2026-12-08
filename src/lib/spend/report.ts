import "server-only";
import { adminClient } from "../supabase/admin";
import { addDays, dayLabel, istInstant, ymdIST } from "../life/format";
import { notifyNitya } from "../notify";
import { spendMessage, type FeatureSpend } from "./labels";

async function byFeature(from: string, to: string): Promise<FeatureSpend[]> {
  const { data, error } = await adminClient().rpc("ai_spend_by_feature", { p_from: from, p_to: to });
  if (error) throw new Error(`ai_spend_by_feature: ${error.message}`);
  return ((data ?? []) as FeatureSpend[]).map((r) => ({ feature: r.feature, calls: Number(r.calls), cost_usd: Number(r.cost_usd) }));
}

/** Yesterday's Claude spend (IST day) and the month to date, sent as a push + Slack DM. */
export async function sendDailySpend(now = new Date()) {
  const today = ymdIST(now);
  const yesterday = addDays(today, -1);
  // "Month so far" is the month yesterday belongs to (on the 1st, the month that just ended).
  const mStart = `${yesterday.slice(0, 8)}01`;
  const end = istInstant(today, "00:00");
  const [day, month, first] = await Promise.all([
    byFeature(istInstant(yesterday, "00:00"), end),
    byFeature(istInstant(mStart, "00:00"), end),
    adminClient().from("ai_usage").select("created_at").order("created_at", { ascending: true }).limit(1).maybeSingle(),
  ]);
  const firstDay = first.data?.created_at ? ymdIST(new Date(first.data.created_at)) : null;
  const msg = spendMessage({
    dayLabel: dayLabel(yesterday, { weekday: "short", day: "numeric", month: "short" }),
    day,
    month,
    monthLabel: dayLabel(mStart, { month: "long" }),
    trackedSince: firstDay && firstDay > mStart ? dayLabel(firstDay, { day: "numeric", month: "short" }) : null,
  });
  const sent = await notifyNitya({ ...msg, url: "/", tag: "spend" });
  return { ...msg, sent };
}
