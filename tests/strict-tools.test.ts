import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { ALL_TOOLS, MERGED_FOR_TEST, STRICT_LIMITS, unionParams } from "@/lib/brain/all-tools";

// Martha's chat sends every tool at once. Over the API's strict-tool limits, every chat
// request fails with a 400 (8 Dec: 17 union params after draft_message gained 3 nullable lists).
describe("strict tool limits", () => {
  for (const [label, tools] of [["as declared", MERGED_FOR_TEST], ["as sent", ALL_TOOLS]] as const) {
    it(`stays within limits ${label}`, () => {
      const strict = tools.filter((t) => "strict" in t && t.strict);
      const unions = strict.reduce((n, t) => n + unionParams("input_schema" in t ? t.input_schema : null), 0);
      expect(strict.length).toBeLessThanOrEqual(STRICT_LIMITS.tools);
      expect(unions).toBeLessThanOrEqual(STRICT_LIMITS.unionParams);
    });
  }
  it("counts nested and anyOf unions", () => {
    expect(unionParams({ properties: { a: { type: ["string", "null"] }, b: { anyOf: [{ type: "string" }, { type: "null" }] }, c: { type: "object", properties: { d: { type: ["integer", "null"] } } } } })).toBe(3);
  });
});
