import { describe, expect, it } from "vitest";
import { horizonOf } from "@/lib/life/horizon";

const now = new Date("2026-12-08T09:30:00Z").getTime(); // 3 PM IST
const base = { priority: 2, due_at: null, created_at: "2026-12-06T10:00:00Z", blocking_others: false };

describe("task horizon", () => {
  it("puts months-overdue items in the long run (Professional Tax)", () => {
    expect(horizonOf({ ...base, title: "Professional Tax Payment", due_at: "2026-09-07T22:30:00Z", created_at: "2026-07-07T08:31:31Z" }, now).horizon).toBe("long");
  });
  it("anything blocked is long-run, with the reason", () => {
    const h = horizonOf({ ...base, title: "Pay advance tax", blocked_on: "funds" }, now);
    expect(h).toMatchObject({ horizon: "long", why: "Waiting on funds" });
  });
  it("a client proposal that's due goes today", () => {
    expect(horizonOf({ ...base, title: "Alvaro B2G Proposal", priority: 1, due_at: "2026-12-07T22:30:00Z" }, now).horizon).toBe("today");
  });
  it("an urgent proposal with no date goes today", () => {
    expect(horizonOf({ ...base, title: "Send Sunil the proposal", priority: 1 }, now).horizon).toBe("today");
  });
  it("normal work is this week", () => {
    expect(horizonOf({ ...base, title: "Distribute the video bank" }, now).horizon).toBe("week");
  });
  it("Nitya's own choice wins", () => {
    expect(horizonOf({ ...base, title: "Alvaro B2G Proposal", priority: 1, due_at: "2026-12-07T22:30:00Z", horizon: "week" }, now)).toMatchObject({ horizon: "week", auto: false });
  });
});
