import { describe, expect, it } from "vitest";
import { DEFAULT_REFLOW, reflow, type BusySpan, type FlexBlock } from "@/lib/life/reflow";

const at = (s: string) => Date.parse(`${s}+05:30`);
const ist = (t: number) => new Date(t + 5.5 * 3600_000).toISOString().slice(0, 16);
const ev = (s: string, e: string, extra: Partial<BusySpan> = {}): BusySpan => ({ start: at(s), end: at(e), ...extra });
const blk = (id: string, s: string, e: string, lane: FlexBlock["lane"] = "goal", lastDay = "2026-12-13"): FlexBlock => ({ id, kind: "plan", lane, start: at(s), end: at(e), lastDay });

// Thursday 10 Dec 2026, Nitya's real day (from his screenshots).
const day = [
  ev("2026-12-10T12:00:00", "2026-12-10T12:30:00"),
  ev("2026-12-10T12:30:00", "2026-12-10T13:00:00"),
  ev("2026-12-10T13:00:00", "2026-12-10T13:30:00", { lunch: true }),
  ev("2026-12-10T13:30:00", "2026-12-10T15:00:00"),
  ev("2026-12-10T15:00:00", "2026-12-10T15:30:00"),
  ev("2026-12-10T15:30:00", "2026-12-10T17:00:00"),
  ev("2026-12-10T19:00:00", "2026-12-10T20:30:00", { workout: true }),
];
const opts = { ...DEFAULT_REFLOW, now: at("2026-12-10T09:00:00") };

describe("reflow", () => {
  it("moves blocks a meeting landed on to the nearest free slot, and keeps the ones that still fit", () => {
    const out = reflow(
      [blk("unblock", "2026-12-10T10:00:00", "2026-12-10T10:35:00", "team"), blk("shivalik", "2026-12-10T14:10:00", "2026-12-10T14:50:00"), blk("b2g", "2026-12-10T15:40:00", "2026-12-10T17:40:00")],
      day,
      opts,
    );
    const by = Object.fromEntries(out.map((r) => [r.id, r]));
    expect(by.unblock.action).toBe("keep");
    expect(by.shivalik.action).toBe("move");
    expect(by.b2g.action).toBe("move");
    for (const r of out) for (const b of day) expect(r.start < b.end + 10 * 60_000 && r.end > b.start - 10 * 60_000).toBe(false);
    // Shivalik (40 min) goes as close to 2:10 as it can: the end of the morning gap, before the noon call.
    expect(ist(by.shivalik.start)).toBe("2026-12-10T11:10");
    // No 2h gap left today (5:10-7 PM is 110 min), so the doc keeps its length and moves to the same time tomorrow.
    expect(ist(by.b2g.start)).toBe("2026-12-11T15:40");
  });

  it("never puts work blocks on top of each other or past working hours", () => {
    const out = reflow([blk("a", "2026-12-10T14:00:00", "2026-12-10T16:00:00"), blk("b", "2026-12-10T14:00:00", "2026-12-10T16:00:00"), blk("c", "2026-12-10T14:00:00", "2026-12-10T16:00:00")], day, opts);
    const placed = out.filter((r) => r.action === "move").sort((x, y) => x.start - y.start);
    for (let i = 1; i < placed.length; i++) expect(placed[i].start).toBeGreaterThanOrEqual(placed[i - 1].end);
    for (const r of placed) expect(ist(r.end).slice(11) <= "19:00" && ist(r.start).slice(11) >= "10:00").toBe(true);
  });

  it("keeps lunch free for work when the calendar has no lunch event", () => {
    const out = reflow([blk("x", "2026-12-11T13:00:00", "2026-12-11T13:45:00")], [ev("2026-12-11T13:30:00", "2026-12-11T14:00:00")], opts);
    expect(out[0].action).toBe("move");
    expect(out[0].end <= at("2026-12-11T13:00:00") || out[0].start >= at("2026-12-11T14:00:00")).toBe(true);
  });

  it("hides a planned gym block when a real workout is already on the calendar", () => {
    const out = reflow([blk("gym", "2026-12-10T10:00:00", "2026-12-10T11:00:00", "fitness")], day, opts);
    expect(out[0].action).toBe("covered");
  });

  it("moves gym/family blocks rather than dropping them, and parks work only when nothing is left", () => {
    const wall = [ev("2026-12-12T06:00:00", "2026-12-13T23:59:00")];
    const out = reflow([blk("fam", "2026-12-12T15:00:00", "2026-12-12T18:00:00", "family"), blk("w", "2026-12-12T10:00:00", "2026-12-12T11:00:00")], wall, opts);
    const by = Object.fromEntries(out.map((r) => [r.id, r]));
    expect(by.fam.action).toBe("park"); // whole weekend booked, nothing left before Sunday ends
    expect(by.w.action).toBe("park");
  });

  it("lets family time sit around a personal lunch instead of pushing it to the evening", () => {
    const out = reflow([blk("fam", "2026-12-13T14:00:00", "2026-12-13T18:00:00", "family")], [ev("2026-12-13T13:00:00", "2026-12-13T14:00:00", { personal: true, lunch: true })], opts);
    expect(out[0].action).toBe("keep");
  });

  it("leaves blocks that already started alone", () => {
    const out = reflow([blk("now", "2026-12-10T12:10:00", "2026-12-10T12:40:00")], day, { ...opts, now: at("2026-12-10T12:20:00") });
    expect(out[0].action).toBe("keep");
  });

  it("frees the slot back when a meeting is cancelled (a still-fitting block keeps its time)", () => {
    const out = reflow([blk("p", "2026-12-11T15:00:00", "2026-12-11T16:00:00")], [], opts);
    expect(out[0]).toMatchObject({ action: "keep", start: at("2026-12-11T15:00:00") });
  });
});
