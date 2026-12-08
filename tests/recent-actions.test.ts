import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { formatActions } from "@/lib/brain/recent-actions";
import { stripIntro } from "@/lib/brain/action-tools";

describe("recent actions", () => {
  it("lists only the last 24 hours, in IST", () => {
    const now = Date.parse("2026-12-08T12:50:00Z");
    const out = formatActions([{ at: now - 30 * 3600_000, what: "old" }, { at: Date.parse("2026-12-08T10:40:00Z"), what: "Phoned Paavan" }], now);
    expect(out).toContain("16:10: Phoned Paavan");
    expect(out).not.toContain("old");
    expect(formatActions([], now)).toBe("");
  });
});

describe("call opening", () => {
  it("doesn't introduce Martha twice", () => {
    expect(stripIntro("Hi Paavan, this is Martha calling for Nitya. He's running 10 minutes late.")).toBe("He's running 10 minutes late.");
    expect(stripIntro("He's running 10 minutes late.")).toBe("He's running 10 minutes late.");
  });
});
