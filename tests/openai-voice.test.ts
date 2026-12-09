import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

describe("Realtime MCP tool", () => {
  it("only sends fields OpenAI Realtime accepts", async () => {
    const { havenMcpTool } = await import("@/lib/voice/openai");
    const allowed = ["type", "server_label", "server_url", "connector_id", "authorization", "headers", "allowed_tools", "require_approval"];
    for (const k of Object.keys(havenMcpTool())) expect(allowed).toContain(k);
  });
  it("offers only tools that exist", async () => {
    const { VOICE_TOOLS } = await import("@/lib/voice/openai");
    const { ALL_TOOLS } = await import("@/lib/brain/all-tools");
    const names = new Set(ALL_TOOLS.map((t) => ("name" in t ? t.name : "")));
    expect(VOICE_TOOLS.filter((n) => !names.has(n))).toEqual([]);
    expect(new Set(VOICE_TOOLS).size).toBe(VOICE_TOOLS.length);
  });
});
