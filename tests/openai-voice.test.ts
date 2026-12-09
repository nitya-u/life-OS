import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

describe("Realtime MCP tool", () => {
  it("only sends fields OpenAI Realtime accepts", async () => {
    const { havenMcpTool } = await import("@/lib/voice/openai");
    const allowed = ["type", "server_label", "server_url", "connector_id", "authorization", "headers", "allowed_tools", "require_approval"];
    for (const k of Object.keys(havenMcpTool())) expect(allowed).toContain(k);
  });
});
