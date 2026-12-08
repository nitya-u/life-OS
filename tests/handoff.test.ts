import { describe, expect, it } from "vitest";
import { handoffComment, handoffSlack, stripHavenLinks } from "../src/lib/life/handoff-text";

const h = {
  title: "Send Alvaro the revised B2G proposal",
  details: "Revise pricing per call.\nhttps://www.nityaumat.com/inbox?thread=abc",
  brief: "Use the Q4 rate card. Context: https://www.nityaumat.com/tasks?tab=team",
  due: "2026-12-09T10:00:00Z",
  quote: "Can you send the revised proposal by Tuesday?",
  source: { kind: "email", subject: "B2G Proposal", fromName: "Alvaro", fromEmail: "alvaro@ar2.com", at: "2026-12-07T23:11:22Z", excerpt: "Hi Nitya…", others: ["gopal@m.energy"] },
  clickupUrl: "https://app.clickup.com/t/86abc",
};

describe("handoff text", () => {
  it("never contains a Haven link", () => {
    for (const text of [handoffSlack(h, "Sahil"), handoffComment(h)]) expect(text).not.toMatch(/nityaumat\.com/);
  });
  it("carries the context inline", () => {
    const s = handoffSlack(h, "Sahil");
    expect(s).toContain("Hi Sahil, can you take this on: *Send Alvaro the revised B2G proposal*");
    expect(s).toContain("Email from Alvaro (alvaro@ar2.com)");
    expect(s).toContain('"B2G Proposal"');
    expect(s).toContain("Can you send the revised proposal by Tuesday?");
    expect(s).toContain("gopal@m.energy");
    expect(s).toContain("https://app.clickup.com/t/86abc");
    expect(handoffComment(h)).toContain("Use the Q4 rate card.");
  });
  it("strips Haven lines and inline links", () => {
    expect(stripHavenLinks("a\nhttps://nityaumat.com/inbox?x=1\nsee https://www.nityaumat.com/tasks here")).toBe("a\nsee  here");
  });
});

describe("stripHavenLinks on ClickUp markdown", () => {
  it("drops markdown links to Haven", () => {
    const md = "Body.\n\nFrom meeting: X\n\\> quote\n[https://www.nityaumat.com/inbox?thread=9e](https://www.nityaumat.com/inbox?thread=9e)\n\n(Added by Martha)";
    expect(stripHavenLinks(md)).toBe("Body.\n\nFrom meeting: X\n\\> quote\n\n(Added by Martha)");
  });
});
