import { describe, expect, it } from "vitest";
import { chunks, DEFAULT_BLOCK_OPTIONS, planBlocks } from "@/lib/life/timeblock";

const at = (s: string) => Date.parse(`${s}+05:30`);
const iso = (t: number) => new Date(t + 5.5 * 3600_000).toISOString().slice(0, 16);
// Tuesday 8 Dec 2026, 09:00 IST
const base = { ...DEFAULT_BLOCK_OPTIONS, now: at("2026-12-08T09:00:00"), lastDay: "2026-12-13" };

describe("chunks", () => {
  it("splits long work into even sessions", () => {
    expect(chunks(60, 120)).toEqual([60]);
    expect(chunks(150, 120)).toEqual([75, 75]);
    expect(chunks(250, 120)).toEqual([85, 85, 80]);
    expect(chunks(3, 120)).toEqual([5]);
  });
});

describe("planBlocks", () => {
  it("fills earliest free time in priority order, around meetings, keeping 11-1 for meetings", () => {
    const busy = [{ start: at("2026-12-08T10:30:00"), end: at("2026-12-08T11:00:00") }];
    const { placed, unplaced } = planBlocks(
      [
        { id: "a", minutes: 20, dueAt: null },
        { id: "b", minutes: 60, dueAt: null },
        { id: "c", minutes: 45, dueAt: null },
      ],
      busy,
      base,
    );
    expect(unplaced).toEqual([]);
    expect(placed.map((p) => [p.id, iso(p.start), iso(p.end)])).toEqual([
      ["a", "2026-12-08T10:00", "2026-12-08T10:20"],
      ["b", "2026-12-08T13:00", "2026-12-08T14:00"], // 11-1 kept for meetings
      ["c", "2026-12-08T14:10", "2026-12-08T14:55"],
    ]);
  });

  it("starts after now, skips weekends and respects the daily cap", () => {
    const { placed, unplaced } = planBlocks(
      [
        { id: "a", minutes: 240, dueAt: null },
        { id: "b", minutes: 120, dueAt: null },
      ],
      [],
      { ...base, now: at("2026-12-11T15:20:00") }, // Friday afternoon
    );
    // Friday 15:30-19:00 is left; a needs two 2h sessions and the weekend is off, so only b fits.
    expect(placed.map((p) => [p.id, iso(p.start)])).toEqual([["b", "2026-12-11T15:30"]]);
    expect(unplaced.map((u) => u.id)).toEqual(["a"]);
  });

  it("uses the meetings window only when nothing else fits, and flags late blocks", () => {
    const busy = [
      { start: at("2026-12-08T10:00:00"), end: at("2026-12-08T11:00:00") },
      { start: at("2026-12-08T13:00:00"), end: at("2026-12-13T23:00:00") },
    ];
    const { placed } = planBlocks([{ id: "x", minutes: 60, dueAt: at("2026-12-08T11:30:00") }], busy, base);
    expect(placed.map((p) => [iso(p.start), p.late])).toEqual([["2026-12-08T11:10", true]]);
  });

  it("is all-or-nothing per task", () => {
    const { placed, unplaced } = planBlocks([{ id: "big", minutes: 600, dueAt: null }, { id: "s", minutes: 30, dueAt: null }], [], { ...base, lastDay: "2026-12-08" });
    expect(placed.map((p) => p.id)).toEqual(["s"]);
    expect(unplaced[0].id).toBe("big");
    expect(iso(placed[0].start)).toBe("2026-12-08T10:00");
  });
});
