import { describe, expect, it } from "vitest";
import { forStore, IDLE_MS, resumable, STORE_CHARS, validConversation, type Msg } from "../src/lib/brain/chat-memory";

const u = (text: string): Msg => ({ role: "user", content: text });
const a = (text: string): Msg => ({ role: "assistant", content: [{ type: "text", text }] });
const call = (id: string): Msg => ({ role: "assistant", content: [{ type: "text", text: "One sec." }, { type: "tool_use", id, name: "whats_waiting", input: {} }] });
const result = (id: string, content = "3 things"): Msg => ({ role: "user", content: [{ type: "tool_result", tool_use_id: id, content }] });

describe("validConversation", () => {
  it("accepts typed turns with look-ups and their results", () => {
    expect(validConversation([u("hi"), a("hello")])).toBe(true);
    expect(validConversation([u("what's waiting?"), call("t1"), result("t1"), a("Three things.")])).toBe(true);
  });
  it("rejects anything the API would refuse", () => {
    expect(validConversation([])).toBe(false);
    expect(validConversation("nope")).toBe(false);
    expect(validConversation([a("hello")])).toBe(false); // starts with Martha
    expect(validConversation([u("a"), u("b"), a("c")])).toBe(false); // roles don't alternate
    expect(validConversation([u("a"), call("t1"), u("typed instead of a result"), a("x")])).toBe(false); // look-up with no result
    expect(validConversation([u("a"), call("t1"), result("other"), a("x")])).toBe(false); // result for a different look-up
    expect(validConversation([u("a"), a("b"), result("t9"), a("c")])).toBe(false); // result nobody asked for
    expect(validConversation([u("a"), call("t1"), result("t1")])).toBe(false); // unfinished
    expect(validConversation([result("t1"), a("x")])).toBe(false); // starts mid look-up
  });
});

describe("forStore", () => {
  it("drops reasoning and shortens long results", () => {
    const thinking = { role: "assistant", content: [{ type: "thinking", thinking: "hmm", signature: "s" }, { type: "tool_use", id: "t1", name: "x", input: {} }] } as unknown as Msg;
    const out = forStore([u("q"), thinking, result("t1", "z".repeat(10_000)), a("done")])!;
    expect(JSON.stringify(out)).not.toContain("thinking");
    const r = (out[2].content as unknown as { content: string }[])[0].content;
    expect(r.length).toBeLessThan(3200);
    expect(r).toContain("shortened");
    expect(validConversation(out)).toBe(true);
  });
  it("removes the oldest exchanges, never splitting a look-up from its result", () => {
    const big = "y".repeat(2500);
    const ms: Msg[] = [];
    for (let i = 0; i < 40; i++) ms.push(u(`q${i}`), call(`t${i}`), result(`t${i}`, big), a(`a${i}`));
    const out = forStore(ms)!;
    expect(JSON.stringify(out).length).toBeLessThanOrEqual(STORE_CHARS);
    expect(validConversation(out)).toBe(true);
    expect(out[out.length - 1]).toEqual(a("a39"));
    expect(out[0].content).toMatch(/^q\d+$/);
  });
  it("gives up rather than store something broken", () => {
    expect(forStore([u("a"), call("t1"), result("t1")])).toBeNull();
  });
});

describe("resumable", () => {
  const now = Date.parse("2026-12-09T10:00:00Z");
  const row = (ago: number, messages: unknown = [u("hi"), a("hello")]) => ({ messages, updated_at: new Date(now - ago).toISOString() });
  it("continues a recent conversation", () => expect(resumable(row(60_000), now)).toHaveLength(2));
  it("starts fresh after 30 idle minutes, with nothing stored, or with broken turns", () => {
    expect(resumable(row(IDLE_MS + 1), now)).toBeNull();
    expect(resumable(null, now)).toBeNull();
    expect(resumable(row(1000, [a("x")]), now)).toBeNull();
  });
});
