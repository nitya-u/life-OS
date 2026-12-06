import { describe, expect, it } from "vitest";
import { redactSensitive } from "../src/lib/redact";
import cases from "./redaction-cases.json";

// The same cases run against the SQL trigger in scripts/test-migrations.mjs.
describe("redactSensitive", () => {
  it.each(cases as [string, string][])("%s", (input, expected) => {
    expect(redactSensitive(input)).toBe(expected);
  });
  it("passes null through", () => {
    expect(redactSensitive(null)).toBeNull();
  });
});
