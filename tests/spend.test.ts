import { describe, expect, it } from "vitest";
import { meter, rateFor, usageFromSSE } from "../src/lib/spend/pricing";
import { spendMessage } from "../src/lib/spend/labels";

describe("meter", () => {
  it("prices Opus 5.5 input, output, cache reads and writes", () => {
    const m = meter("claude-opus-5-5", {
      input_tokens: 1_000_000,
      output_tokens: 100_000,
      cache_read_input_tokens: 1_000_000,
      cache_creation_input_tokens: 1_000_000,
      cache_creation: { ephemeral_5m_input_tokens: 1_000_000, ephemeral_1h_input_tokens: 0 },
    });
    // 4 + 2 + 0.2 + 5
    expect(m.cost_usd).toBeCloseTo(11.2, 6);
    expect(m.cache_write_5m_tokens).toBe(1_000_000);
  });

  it("falls back to cache_creation_input_tokens as a 5-minute write", () => {
    expect(meter("claude-sonnet-5-5", { cache_creation_input_tokens: 1_000_000 }).cost_usd).toBeCloseTo(2.5, 6);
  });

  it("charges web searches and fast mode", () => {
    expect(meter("claude-opus-5-5", { server_tool_use: { web_search_requests: 3 } }).cost_usd).toBeCloseTo(0.03, 6);
    expect(meter("claude-opus-5-5", { output_tokens: 1_000_000, speed: "fast" }).cost_usd).toBeCloseTo(40, 6);
  });

  it("sums iterations, each at its own model's price", () => {
    const m = meter("claude-opus-5", {
      input_tokens: 10,
      iterations: [
        { type: "message", model: "claude-opus-5-5", input_tokens: 1_000_000, output_tokens: 0 },
        { type: "fallback_message", model: "claude-opus-5", input_tokens: 1_000_000, output_tokens: 0 },
      ],
    });
    expect(m.cost_usd).toBeCloseTo(9, 6);
    expect(m.input_tokens).toBe(2_000_000);
  });

  it("matches dated ids and defaults unknown models to Opus 5.5", () => {
    expect(rateFor("claude-haiku-5-5-20261001").input).toBe(0.1);
    expect(rateFor("something-new").input).toBe(4);
  });
});

describe("usageFromSSE", () => {
  it("reads model and final usage from a stream", () => {
    const sse = [
      "event: message_start",
      `data: ${JSON.stringify({ type: "message_start", message: { model: "claude-opus-5-5", usage: { input_tokens: 50, cache_read_input_tokens: 900, output_tokens: 1 } } })}`,
      "",
      "event: message_delta",
      `data: ${JSON.stringify({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 120, input_tokens: null } })}`,
      "",
    ].join("\n");
    const got = usageFromSSE(sse);
    expect(got?.model).toBe("claude-opus-5-5");
    expect(got?.usage.output_tokens).toBe(120);
    expect(got?.usage.input_tokens).toBe(50);
    expect(got?.usage.cache_read_input_tokens).toBe(900);
  });
});

describe("spendMessage", () => {
  it("leads with the total and the biggest features", () => {
    const m = spendMessage({
      dayLabel: "Mon, 8 Dec",
      day: [
        { feature: "chat", calls: 20, cost_usd: 3.5 },
        { feature: "email-reading", calls: 80, cost_usd: 6.25 },
      ],
      month: [{ feature: "chat", calls: 40, cost_usd: 20 }],
      monthLabel: "December",
      trackedSince: "8 Dec",
    });
    expect(m.title).toBe("Claude spend yesterday: $9.75");
    expect(m.body).toContain("Mon, 8 Dec: $9.75 across 100 Claude calls.");
    expect(m.body).toContain("Reading email for tasks $6.25 · Chat with Martha $3.50");
    expect(m.body).toContain("December so far: $20.00 (tracking since 8 Dec).");
  });

  it("says so when nothing ran", () => {
    expect(spendMessage({ dayLabel: "Sun", day: [], month: [], monthLabel: "December" }).body).toContain("no Claude calls");
  });
});
