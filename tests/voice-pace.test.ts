import { describe, expect, it, vi } from "vitest";
import { pacedTurn, type PaceOptions } from "@/lib/voice/pace";

const opts = (late: (p: Promise<string>) => void = () => {}): PaceOptions => ({ fillerMs: 100, handoffMs: 300, quietMs: 100, maxMs: 1000, filler: () => "One moment.", handoff: "I'll message you.", onLate: late });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("pacedTurn", () => {
  it("answers straight through when Martha is quick", async () => {
    const out: string[] = [];
    const r = await pacedTurn(async (say) => (say("Hi."), "Hi."), (t) => out.push(t), opts());
    expect(r).toBe("done");
    expect(out.join("")).toBe("Hi.");
  });

  it("says a filler while she looks something up, then her answer", async () => {
    const out: string[] = [];
    const r = await pacedTurn(async (say) => (await wait(180), say("Done."), "Done."), (t) => out.push(t), opts());
    expect(r).toBe("done");
    expect(out.join("")).toBe("One moment. Done.");
  });

  it("hands off a slow job, and the job keeps running", async () => {
    const out: string[] = [];
    const late = vi.fn();
    const r = await pacedTurn(async (say) => (await wait(600), say("Too late to speak."), "Task saved."), (t) => out.push(t), opts(late));
    expect(r).toBe("handed_off");
    expect(out.join("")).toBe("One moment.  I'll message you.");
    expect(late).toHaveBeenCalledOnce();
    await expect(late.mock.calls[0][0]).resolves.toBe("Task saved.");
    expect(out.join("")).not.toContain("Too late");
  });

  it("doesn't cut her off mid-sentence", async () => {
    const out: string[] = [];
    const r = await pacedTurn(
      async (say) => {
        for (let i = 0; i < 8; i++) {
          say(`w${i} `);
          await wait(50);
        }
        return "ok";
      },
      (t) => out.push(t),
      opts(),
    );
    expect(r).toBe("done");
    expect(out.join("")).toBe("w0 w1 w2 w3 w4 w5 w6 w7 ");
  });
});
