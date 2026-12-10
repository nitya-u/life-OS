import { describe, expect, it } from "vitest";
import { istLabel, parseEatenAt } from "@/lib/health/eaten-at";

// 10 Dec 2026, 01:05 IST
const now = new Date("2026-12-09T19:35:00Z");

describe("parseEatenAt", () => {
  it("null or empty means now", () => {
    expect(parseEatenAt(null, now)).toEqual({ ok: true, at: null });
    expect(parseEatenAt("", now)).toEqual({ ok: true, at: null });
  });
  it("reads a bare local time as IST, so a late entry lands on the previous day", () => {
    const r = parseEatenAt("2026-12-09T23:00", now);
    expect(r.ok && r.at?.toISOString()).toBe("2026-12-09T17:30:00.000Z");
    expect(r.ok && r.at && istLabel(r.at)).toMatch(/9 Dec.*11:00\s?pm/i);
  });
  it("keeps an explicit offset", () => {
    const r = parseEatenAt("2026-12-09T23:00:00+05:30", now);
    expect(r.ok && r.at?.toISOString()).toBe("2026-12-09T17:30:00.000Z");
  });
  it("rejects the future and very old dates", () => {
    expect(parseEatenAt("2026-12-10T09:00", now).ok).toBe(false);
    expect(parseEatenAt("2026-11-01T09:00", now).ok).toBe(false);
    expect(parseEatenAt("last night", now).ok).toBe(false);
  });
});
