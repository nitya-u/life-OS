import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

describe("Claude app connector tool list", () => {
  it("offers every Martha tool once, with a name the MCP spec accepts and an object schema", async () => {
    const { ALL_TOOLS } = await import("../src/lib/brain/all-tools");
    const tools = ALL_TOOLS as { name?: string; input_schema?: { type?: string } }[];
    const names = tools.map((t) => t.name);
    expect(names.every((n) => typeof n === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(n))).toBe(true);
    expect(new Set(names).size).toBe(names.length);
    expect(tools.every((t) => t.input_schema?.type === "object")).toBe(true);
    expect(names).toEqual(expect.arrayContaining(["draft_message", "send_draft"]));
  });
});
