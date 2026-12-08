import { describe, expect, it } from "vitest";
import { replySettlement, subjectWords, type Msg, type OwedThread } from "../src/lib/life/replies-rules";

const NOW = Date.parse("2026-12-08T03:00:00Z");
const ctx = { mine: new Set(["nitya@ved.us", "nitya@sherpa.social"]), ownDomains: new Set(["sherpa.social", "ved.us"]), now: NOW };
const thread = (over: Partial<OwedThread> = {}): OwedThread => ({ id: "t1", source: "gmail", account_id: "a", external_id: "x", subject: "EX-PLORE MORE — need 4 website photos first", last_message_at: null, ...over });
const msg = (over: Partial<Msg>): Msg => ({ thread_id: "t1", direction: "inbound", from_email: "sarah@photo.com", to_emails: ["nitya@ved.us"], cc_emails: [], sent_at: "2026-12-07T10:00:00Z", ...over });

describe("replySettlement", () => {
  it("keeps a real unanswered ask", () => {
    expect(replySettlement(thread(), [msg({})], [], [], ctx)).toBeNull();
  });
  it("sees a reply in the same thread", () => {
    const v = replySettlement(thread(), [msg({}), msg({ direction: "outbound", from_email: "nitya@ved.us", sent_at: "2026-12-07T11:00:00Z" })], [], [], ctx);
    expect(v?.status).toBe("waiting");
  });
  it("sees a reply sent to the same person from another thread or account", () => {
    const sent = [msg({ thread_id: "t2", direction: "outbound", from_email: "nitya@sherpa.social", to_emails: ["sarah@photo.com"], sent_at: "2026-12-07T12:00:00Z", subject: "Adjusted specs" })];
    const v = replySettlement(thread(), [msg({})], [], sent, ctx);
    expect(v).toMatchObject({ status: "waiting", kind: "elsewhere" });
  });
  it("ignores a mail to the same person sent before the ask", () => {
    const sent = [msg({ thread_id: "t2", direction: "outbound", to_emails: ["sarah@photo.com"], sent_at: "2026-12-06T12:00:00Z" })];
    expect(replySettlement(thread(), [msg({})], [], sent, ctx)).toBeNull();
  });
  it("needs a matching subject when the person is on Nitya's own team", () => {
    const ask = msg({ from_email: "rahela@sherpa.social" });
    const unrelated = msg({ thread_id: "t2", direction: "outbound", to_emails: ["rahela@sherpa.social"], sent_at: "2026-12-07T12:00:00Z", subject: "Payroll" });
    expect(replySettlement(thread(), [ask], [], [unrelated], ctx)).toBeNull();
    const related = { ...unrelated, subject: "Re: website photos" };
    expect(replySettlement(thread(), [ask], [], [related], ctx)?.kind).toBe("elsewhere");
  });
  it("clears the thread when every task from it is closed", () => {
    expect(replySettlement(thread(), [msg({})], [{ status: "done", closed_by: "me" }], [], ctx)?.status).toBe("done");
    expect(replySettlement(thread(), [msg({})], [{ status: "done", closed_by: "me" }, { status: "todo", closed_by: null }], [], ctx)).toBeNull();
  });
  it("treats service senders and old mail as nothing owed", () => {
    expect(replySettlement(thread(), [msg({ from_email: "hello@mercury.com" })], [], [], ctx)?.kind).toBe("robot");
    expect(replySettlement(thread(), [msg({ sent_at: "2026-11-25T10:00:00Z" })], [], [], ctx)?.kind).toBe("stale");
  });
  it("leaves Slack to the live check", () => {
    expect(replySettlement(thread({ source: "slack" }), [msg({ from_email: "dhruva@sherpa.social" })], [], [], ctx)).toBeNull();
  });
});

describe("subjectWords", () => {
  it("drops reply prefixes and filler", () => {
    expect([...subjectWords("Re: FW: Paid Collaboration with Prashant Desai")]).toEqual(["paid", "collaboration", "prashant", "desai"]);
  });
});
