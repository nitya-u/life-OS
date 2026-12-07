export const LANES = ["team", "goal", "fitness", "family", "admin"] as const;
export type Lane = (typeof LANES)[number];

export const LANE_LABEL: Record<Lane, string> = {
  team: "Unblock the team",
  goal: "Long-term goals",
  fitness: "Fitness",
  family: "Family",
  admin: "Admin",
};

export const LANE_SHORT: Record<Lane, string> = {
  team: "Team",
  goal: "Goals",
  fitness: "Fitness",
  family: "Family",
  admin: "Admin",
};

export function isLane(v: unknown): v is Lane {
  return typeof v === "string" && (LANES as readonly string[]).includes(v);
}

/** Best guess at a task's lane when Martha hasn't classified it yet. */
export function guessLane(t: { lane?: string | null; category?: string | null; owner?: string | null; blocking_others?: boolean | null; business_slug?: string | null; title?: string }): Lane {
  if (isLane(t.lane)) return t.lane;
  if (t.blocking_others) return "team";
  const c = (t.category ?? "").toLowerCase();
  if (c === "operational") return "team";
  if (c === "strategic" || c === "growth") return "goal";
  const title = (t.title ?? "").toLowerCase();
  if (/\b(gym|workout|run|yoga|doctor|physio|diet|meal prep)\b/.test(title)) return "fitness";
  if (/\b(wife|kids?|family|mom|dad|anniversary|birthday|dinner)\b/.test(title)) return "family";
  if (t.business_slug === "personal") return "admin";
  return "team";
}
