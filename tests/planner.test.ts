import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ adminClient: () => ({}) }));
vi.mock("@/lib/brain/claude", () => ({ claude: () => ({}), FALLBACK: {} }));

const { cleanBlocks, nextPlanningWeek } = await import("@/lib/life/planner");

describe("cleanBlocks", () => {
  const busy = [{ starts_at: "2026-12-07T05:30:00.000Z", ends_at: "2026-12-07T06:30:00.000Z" }]; // Mon 11:00-12:00 IST
  const base = { lane: "goal" as const, title: "x", task_refs: [], quest_id: null, reason: "r" };

  it("drops blocks that clash with meetings, overlap each other, or fall outside the week", () => {
    const out = cleanBlocks(
      [
        { ...base, day: "2026-12-07", start: "10:30", end: "11:30" }, // clashes with meeting
        { ...base, day: "2026-12-07", start: "09:30", end: "10:30" }, // ok
        { ...base, day: "2026-12-07", start: "10:00", end: "10:45" }, // overlaps previous
        { ...base, day: "2026-12-14", start: "09:00", end: "10:00" }, // next week
        { ...base, day: "2026-12-08", start: "11:00", end: "10:00" }, // ends before start
        { ...base, day: "2026-12-08", start: "07:00", end: "07:45", lane: "fitness" as const }, // ok
      ],
      "2026-12-07",
      busy,
    );
    expect(out.map((b) => b.starts_at)).toEqual(["2026-12-07T04:00:00.000Z", "2026-12-08T01:30:00.000Z"]);
  });
});

describe("nextPlanningWeek", () => {
  it("plans next week from Friday to Sunday, this week otherwise", () => {
    expect(nextPlanningWeek(new Date("2026-12-06T12:00:00Z"))).toBe("2026-12-07"); // Sunday
    expect(nextPlanningWeek(new Date("2026-12-08T06:00:00Z"))).toBe("2026-12-07"); // Tuesday
    expect(nextPlanningWeek(new Date("2026-12-11T06:00:00Z"))).toBe("2026-12-14"); // Friday
  });
});
