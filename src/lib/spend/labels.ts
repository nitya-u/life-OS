/** Plain names for the features that call Claude, as Nitya sees them in the alert. */
const LABELS: Record<string, string> = {
  chat: "Chat with Martha",
  martha: "Martha (Slack, Claude app)",
  voice: "Voice",
  "partner-chat": "Aishu's chat",
  "email-reading": "Reading email for tasks",
  "email-prescreen": "Email first pass (silent trial)",
  triage: "Sorting tasks",
  "task-closing": "Closing finished tasks",
  "morning-brief": "Morning brief",
  "week-plan": "Weekly plan",
  "health-review": "Health review",
  "meal-photo": "Meal photos",
  "statement-audit": "Reading bank statements",
  other: "Other",
};
export const featureLabel = (f: string) => LABELS[f] ?? f;

export const usd = (n: number) => (n > 0 && n < 0.01 ? "<$0.01" : `$${n.toFixed(2)}`);

export type FeatureSpend = { feature: string; calls: number; cost_usd: number };

const total = (rows: FeatureSpend[]) => rows.reduce((s, r) => s + Number(r.cost_usd), 0);

/** The alert text: yesterday's total and where it went, then the month so far. */
export function spendMessage(p: { dayLabel: string; day: FeatureSpend[]; month: FeatureSpend[]; monthLabel: string; trackedSince?: string | null }) {
  const calls = p.day.reduce((s, r) => s + Number(r.calls), 0);
  const sorted = [...p.day].sort((a, b) => Number(b.cost_usd) - Number(a.cost_usd));
  const top = sorted
    .slice(0, 4)
    .filter((r) => Number(r.cost_usd) > 0)
    .map((r) => `${featureLabel(r.feature)} ${usd(Number(r.cost_usd))}`);
  const rest = total(sorted.slice(4));
  if (rest > 0) top.push(`everything else ${usd(rest)}`);
  const lines = [
    calls ? `${p.dayLabel}: ${usd(total(p.day))} across ${calls} Claude calls.` : `${p.dayLabel}: no Claude calls.`,
    top.join(" · "),
    `${p.monthLabel} so far: ${usd(total(p.month))}${p.trackedSince ? ` (tracking since ${p.trackedSince})` : ""}.`,
  ];
  return { title: `Claude spend yesterday: ${usd(total(p.day))}`, body: lines.filter(Boolean).join("\n") };
}
