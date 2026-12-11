import { describe, expect, it } from "vitest";
import { busyMinutes, canMove, clashes, clock, dur, freeGaps, layoutDay, snap } from "../src/lib/life/cal-layout";

describe("calendar grid layout", () => {
  it("puts overlapping events side by side and lone ones full width", () => {
    const p = layoutDay([
      { key: "a", s: 600, e: 660 },
      { key: "b", s: 630, e: 690 },
      { key: "c", s: 720, e: 750 },
    ]);
    const by = Object.fromEntries(p.map((x) => [x.key, x]));
    expect([by.a.col, by.a.cols, by.b.col, by.b.cols]).toEqual([0, 2, 1, 2]);
    expect([by.c.col, by.c.cols]).toEqual([0, 1]);
  });

  it("flags clashes between real meetings only", () => {
    const c = clashes([
      { key: "m1", s: 600, e: 660, hard: true },
      { key: "m2", s: 645, e: 700, hard: true },
      { key: "blk", s: 600, e: 700, hard: false },
      { key: "m3", s: 700, e: 730, hard: true },
    ]);
    expect([...c].sort()).toEqual(["m1", "m2"]);
  });

  it("finds free time between meetings inside work hours", () => {
    const gaps = freeGaps(
      [
        { s: 600, e: 660 },
        { s: 650, e: 720 },
        { s: 780, e: 800 },
      ],
      600,
      900,
      30,
    );
    expect(gaps).toEqual([
      { s: 720, e: 780 },
      { s: 800, e: 900 },
    ]);
  });

  it("counts busy time once when meetings overlap", () => {
    expect(busyMinutes([{ s: 600, e: 660 }, { s: 630, e: 690 }, { s: 700, e: 710 }])).toBe(100);
  });

  it("formats and snaps", () => {
    expect(snap(37)).toBe(30);
    expect(snap(38)).toBe(45);
    expect(dur(80)).toBe("1h 20m");
    expect(dur(45)).toBe("45m");
    expect(clock(16 * 60 + 30)).toBe("4:30 pm");
    expect(clock(0)).toBe("12 am");
  });

  it("only lets Nitya move events he organises", () => {
    expect(canMove([])).toBe(true);
    expect(canMove([{ self: true }])).toBe(true);
    expect(canMove([{ self: true, organizer: true }, { self: false }])).toBe(true);
    expect(canMove([{ self: true }, { self: false, organizer: true }])).toBe(false);
    expect(canMove([{ self: true }, { self: false }])).toBe(true); // older rows: unknown, let the calendar decide
  });
});
