import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { editRecipients, mergeRecipients, parseEmailList, recipientsLabel, replyAllRecipients } from "../src/lib/outbound/recipients";
import { buildRawEmail } from "../src/lib/outbound/send";

const mine = new Set(["nitya@ved.us", "nitya@sherpa.social", "contact@sherpa.social"]);

describe("replyAllRecipients", () => {
  it("replies to the sender plus everyone on To and Cc, without Nitya", () => {
    const r = replyAllRecipients({ from: "Manan <Manan@acme.com>", to: ["nitya@ved.us", "sarah@acme.com"], cc: ["ops@acme.com", "nitya@sherpa.social"] }, mine);
    expect(r).toEqual({ to: ["manan@acme.com", "sarah@acme.com"], cc: ["ops@acme.com"] });
  });
  it("uses Reply-To when the sender set one", () => {
    expect(replyAllRecipients({ from: "noreply@x.com", replyTo: "team@x.com", to: ["nitya@ved.us"], cc: [] }, mine).to).toEqual(["team@x.com"]);
  });
  it("when Nitya wrote last, goes back to the same people", () => {
    const r = replyAllRecipients({ from: "nitya@ved.us", to: ["a@x.com"], cc: ["b@x.com"], fromMe: true }, mine);
    expect(r).toEqual({ to: ["a@x.com"], cc: ["b@x.com"] });
  });
  it("never lists the same person twice", () => {
    const r = replyAllRecipients({ from: "a@x.com", to: ["a@x.com", "b@x.com"], cc: ["b@x.com", "c@x.com"] }, mine);
    expect(r).toEqual({ to: ["a@x.com", "b@x.com"], cc: ["c@x.com"] });
  });
  it("moves a Cc up when nobody else is on To", () => {
    expect(replyAllRecipients({ from: "nitya@ved.us", to: ["contact@sherpa.social"], cc: ["x@y.com"], fromMe: true }, mine)).toEqual({ to: ["x@y.com"], cc: [] });
  });
});

describe("editRecipients", () => {
  it("drops by address or by name fragment, adds Cc, never adds Nitya", () => {
    const r = editRecipients({ to: ["manan@acme.com", "sarah@acme.com"], cc: ["ops@acme.com"] }, { remove: ["sarah"], addCc: ["new@acme.com", "nitya@ved.us"] }, mine);
    expect(r).toEqual({ to: ["manan@acme.com"], cc: ["ops@acme.com", "new@acme.com"] });
    expect(recipientsLabel(r)).toBe("manan@acme.com; Cc ops@acme.com, new@acme.com");
  });
  it("parses typed lists", () => {
    expect(parseEmailList("a@x.com, B@y.com;nope  c@z.io")).toEqual(["a@x.com", "b@y.com", "c@z.io"]);
  });
});

describe("buildRawEmail", () => {
  it("writes a Cc header only when there is one", () => {
    const dec = (raw: string) => Buffer.from(raw, "base64url").toString();
    expect(dec(buildRawEmail({ from: "n@v.us", to: "a@x.com", cc: "b@x.com", subject: "Re: hi", body: "ok" }))).toContain("Cc: b@x.com");
    expect(dec(buildRawEmail({ from: "n@v.us", to: "a@x.com", subject: "Re: hi", body: "ok" }))).not.toContain("Cc:");
  });
});

describe("mergeRecipients", () => {
  it("brings back people a one-person reply dropped", () => {
    const narrowed = replyAllRecipients({ from: "nitya@ved.us", to: ["gopal@m.energy"], cc: [], fromMe: true }, mine);
    const lastIn = replyAllRecipients({ from: "gopal@m.energy", to: ["nitya@ved.us"], cc: ["alvaro@ar2.com", "rahela@sherpa.social"] }, mine);
    expect(mergeRecipients(narrowed, lastIn)).toEqual({ to: ["gopal@m.energy"], cc: ["alvaro@ar2.com", "rahela@sherpa.social"] });
  });
});
