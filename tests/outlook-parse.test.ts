import { describe, expect, it } from "vitest";
import { parseGraphMessage } from "../src/lib/microsoft/outlook-parse";

describe("parseGraphMessage", () => {
  it("uses uniqueBody and maps addresses", () => {
    const p = parseGraphMessage({
      id: "AAMk1",
      conversationId: "conv1",
      subject: "Board pack",
      from: { emailAddress: { name: "Ravi", address: "Ravi@Client.in" } },
      toRecipients: [{ emailAddress: { address: "nitya@prospicience.in" } }],
      sentDateTime: "2026-12-05T09:00:00Z",
      uniqueBody: { contentType: "html", content: "<p>Please share the board pack by Tuesday.</p>" },
      body: { contentType: "html", content: "<p>Please share the board pack by Tuesday.</p><blockquote>old</blockquote>" },
      internetMessageHeaders: [],
    });
    expect(p.bodyText).toBe("Please share the board pack by Tuesday.");
    expect(p.from).toEqual({ name: "Ravi", email: "ravi@client.in" });
    expect(p.threadId).toBe("conv1");
    expect(p.isBulk).toBe(false);
  });
  it("flags list mail as bulk and falls back to stripping quotes", () => {
    const p = parseGraphMessage({
      id: "2",
      conversationId: "c",
      from: { emailAddress: { address: "news@brand.com" } },
      body: { contentType: "text", content: "Big sale\n\nOn Mon, 1 Dec 2026, X wrote:\n> old" },
      internetMessageHeaders: [{ name: "List-Unsubscribe", value: "<mailto:x>" }],
    });
    expect(p.isBulk).toBe(true);
    expect(p.bodyText).toBe("Big sale");
  });
});
