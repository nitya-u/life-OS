import { describe, expect, it } from "vitest";
import { addDays, istInstant, minutesOfDayIST, money, weekStartIST } from "@/lib/life/format";
import { guessLane } from "@/lib/life/lanes";

describe("life format helpers", () => {
  it("finds Monday of the IST week", () => {
    expect(weekStartIST(new Date("2026-12-06T20:00:00Z"))).toBe("2026-12-07"); // Mon 7 Dec, 01:30 IST
    expect(weekStartIST(new Date("2026-12-06T10:00:00Z"))).toBe("2026-11-30"); // Sun 6 Dec IST
  });
  it("adds days and converts IST times", () => {
    expect(addDays("2026-12-07", 6)).toBe("2026-12-13");
    expect(istInstant("2026-12-07", "09:30")).toBe("2026-12-07T04:00:00.000Z");
    expect(minutesOfDayIST("2026-12-07T04:00:00.000Z")).toBe(570);
  });
  it("formats lakhs compactly", () => {
    expect(money(650000, "INR", true)).toBe("₹6.5L");
    expect(money(1200, "USD")).toBe("$1,200");
  });
  it("guesses lanes from ClickUp category and words", () => {
    expect(guessLane({ category: "Growth" })).toBe("goal");
    expect(guessLane({ category: "Operational" })).toBe("team");
    expect(guessLane({ title: "Book anniversary dinner" })).toBe("family");
    expect(guessLane({ lane: "fitness", title: "x" })).toBe("fitness");
  });
});
