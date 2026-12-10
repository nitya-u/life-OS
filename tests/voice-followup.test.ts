import { describe, expect, it } from "vitest";
import { toolFollowUp } from "../src/lib/voice/followup";

const call = (id: string) => ({ id, type: "mcp_call" });

describe("toolFollowUp", () => {
  it("asks for a reply once the response is done and the tool call has finished", () => {
    const f = toolFollowUp();
    expect(f.onEvent({ type: "response.created" })).toBe(false);
    expect(f.onEvent({ type: "response.output_item.added", item: call("a") })).toBe(false);
    expect(f.onEvent({ type: "response.done" })).toBe(false);
    expect(f.onEvent({ type: "response.mcp_call.completed", item_id: "a" })).toBe(true);
    expect(f.onEvent({ type: "response.output_item.done", item: call("a") })).toBe(false);
  });
  it("waits for the response to end when the tool finishes first", () => {
    const f = toolFollowUp();
    f.onEvent({ type: "response.created" });
    f.onEvent({ type: "response.output_item.added", item: call("a") });
    expect(f.onEvent({ type: "response.output_item.done", item: call("a") })).toBe(false);
    expect(f.onEvent({ type: "response.done" })).toBe(true);
  });
  it("waits for every call and also continues after a failed one", () => {
    const f = toolFollowUp();
    f.onEvent({ type: "response.created" });
    f.onEvent({ type: "response.output_item.added", item: call("a") });
    f.onEvent({ type: "response.output_item.added", item: call("b") });
    f.onEvent({ type: "response.done" });
    expect(f.onEvent({ type: "response.mcp_call.completed", item_id: "a" })).toBe(false);
    expect(f.onEvent({ type: "response.mcp_call.failed", item_id: "b" })).toBe(true);
  });
  it("does nothing for a reply without tools, or when he starts talking", () => {
    const f = toolFollowUp();
    f.onEvent({ type: "response.created" });
    expect(f.onEvent({ type: "response.done" })).toBe(false);
    f.onEvent({ type: "response.created" });
    f.onEvent({ type: "response.output_item.added", item: call("a") });
    f.onEvent({ type: "response.done" });
    f.onEvent({ type: "input_audio_buffer.speech_started" });
    expect(f.onEvent({ type: "response.mcp_call.completed", item_id: "a" })).toBe(false);
  });
});
