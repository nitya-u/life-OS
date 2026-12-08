import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { createHmac } from "node:crypto";
import { callTicket, readTicket, verifyOpenaiWebhook } from "@/lib/voice/openai";

describe("OpenAI voice", () => {
  it("verifies Standard Webhooks signatures", () => {
    const secret = "whsec_" + Buffer.from("k".repeat(32)).toString("base64");
    const body = '{"type":"realtime.call.incoming"}';
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = createHmac("sha256", Buffer.from("k".repeat(32))).update(`msg_1.${ts}.${body}`).digest("base64");
    const h = (s: string) => new Headers({ "webhook-id": "msg_1", "webhook-timestamp": ts, "webhook-signature": s });
    expect(verifyOpenaiWebhook(body, h(`v1,bad v1,${sig}`), secret)).toBe(true);
    expect(verifyOpenaiWebhook(body + " ", h(`v1,${sig}`), secret)).toBe(false);
    expect(verifyOpenaiWebhook(body, h(`v1,${sig}`), undefined)).toBe(false);
  });

  it("only accepts fresh, signed call tickets", () => {
    process.env.VOICE_LLM_SECRET = "s3cret";
    const t = callTicket("Morning brief: three things today.");
    expect(readTicket(t)).toEqual({ greeting: "Morning brief: three things today." });
    expect(readTicket(t.replace(/.$/, (c) => (c === "A" ? "B" : "A")))).toBeNull();
    expect(readTicket(callTicket("", Date.now() - 11 * 60_000))).toBeNull();
    expect(readTicket(null)).toBeNull();
  });
});

describe("Realtime MCP tool", () => {
  it("only sends fields OpenAI Realtime accepts", async () => {
    const { havenMcpTool } = await import("@/lib/voice/openai");
    const allowed = ["type", "server_label", "server_url", "connector_id", "authorization", "headers", "allowed_tools", "require_approval"];
    for (const k of Object.keys(havenMcpTool())) expect(allowed).toContain(k);
  });
});
