import { describe, expect, it } from "vitest";
import { parseAddressList, parseMessage, stripQuoted, htmlToText } from "../src/lib/google/gmail-parse";

const b64 = (s: string) => Buffer.from(s).toString("base64url");

describe("parseAddressList", () => {
  it("handles names with commas and bare addresses", () => {
    expect(parseAddressList('"Shah, Priya" <Priya@Acme.com>, bob@x.io')).toEqual([
      { name: "Shah, Priya", email: "priya@acme.com" },
      { name: null, email: "bob@x.io" },
    ]);
  });
});

describe("stripQuoted", () => {
  it("drops reply history", () => {
    const t = "Sounds good, send the deck by Friday.\n\nOn Mon, 1 Dec 2026 at 10:00, Nitya <n@x.com> wrote:\n> old stuff";
    expect(stripQuoted(t)).toBe("Sounds good, send the deck by Friday.");
  });
  it("handles Gmail's wrapped 'On ... wrote:' line", () => {
    const t = "Yes please.\n\nOn Mon, 1 Dec 2026 at 10:00, Nitya Umat\n<n@x.com> wrote:\n> old";
    expect(stripQuoted(t)).toBe("Yes please.");
  });
  it("drops Outlook-style history", () => {
    const t = "Approved.\n\nFrom: A <a@b.com>\nSent: Monday\nSubject: x\n\nold";
    expect(stripQuoted(t)).toBe("Approved.");
  });
});

describe("htmlToText", () => {
  it("strips tags and gmail quotes", () => {
    expect(htmlToText('<div>Hi<br>Can you call me?</div><div class="gmail_quote">old</div>')).toBe("Hi\nCan you call me?");
  });
});

describe("parseMessage", () => {
  const base = {
    id: "m1",
    threadId: "t1",
    internalDate: "1765000000000",
    labelIds: ["INBOX"],
    snippet: "Can you",
  };
  it("prefers text/plain and flags normal mail as not bulk", () => {
    const p = parseMessage({
      ...base,
      payload: {
        mimeType: "multipart/alternative",
        headers: [
          { name: "From", value: "Client <client@acme.com>" },
          { name: "To", value: "nitya@sherpa.com" },
          { name: "Subject", value: "Pricing" },
        ],
        parts: [
          { mimeType: "text/plain", body: { data: b64("Can you send pricing by Thursday?") } },
          { mimeType: "text/html", body: { data: b64("<p>ignored</p>") } },
        ],
      },
    });
    expect(p.bodyText).toBe("Can you send pricing by Thursday?");
    expect(p.from).toEqual({ name: "Client", email: "client@acme.com" });
    expect(p.isBulk).toBe(false);
    expect(p.sentAt.getTime()).toBe(1765000000000);
  });
  it("flags newsletters as bulk", () => {
    const p = parseMessage({
      ...base,
      payload: {
        mimeType: "text/html",
        headers: [
          { name: "From", value: "News <news@brand.com>" },
          { name: "List-Unsubscribe", value: "<mailto:u@brand.com>" },
        ],
        body: { data: b64("<p>Sale!</p>") },
      },
    });
    expect(p.isBulk).toBe(true);
    expect(p.bodyText).toBe("Sale!");
  });
});

describe("shared inboxes", () => {
  it("does not treat mail through our own Google Group as bulk", () => {
    const msg = {
      id: "m",
      threadId: "t",
      labelIds: ["INBOX"],
      payload: {
        mimeType: "text/plain",
        headers: [
          { name: "From", value: "Lead <lead@bigco.com>" },
          { name: "To", value: "contact@sherpa.social" },
          { name: "List-Id", value: "<contact.sherpa.social>" },
          { name: "List-Unsubscribe", value: "<https://groups.google.com/...>" },
        ],
        body: { data: Buffer.from("We'd like a proposal").toString("base64url") },
      },
    };
    expect(parseMessage(msg, ["sherpa.social"]).isBulk).toBe(false);
    expect(parseMessage(msg, []).isBulk).toBe(true);
  });
});
