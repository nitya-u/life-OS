import { describe, expect, it } from "vitest";
import { dueToTimestamp, EXTRACTION_SYSTEM_PROMPT, renderThreadForExtraction } from "../src/lib/brain/extract-prompt";

describe("dueToTimestamp", () => {
  it("defaults date-only due dates to 6pm IST", () => {
    expect(dueToTimestamp("2026-12-11", null)).toBe("2026-12-11T12:30:00.000Z");
  });
  it("uses the given time", () => {
    expect(dueToTimestamp("2026-12-11", "09:30")).toBe("2026-12-11T04:00:00.000Z");
  });
  it("rejects junk", () => {
    expect(dueToTimestamp("next friday", null)).toBeNull();
  });
});

describe("renderThreadForExtraction", () => {
  it("marks new messages, labels Nitya's outbound mail and lists open tasks", () => {
    const out = renderThreadForExtraction({
      now: new Date("2026-12-06T07:00:00Z"),
      timezone: "Asia/Calcutta",
      accountEmail: "nitya@sherpa.com",
      defaultBusinessSlug: "sherpa",
      subject: "Pricing",
      businesses: [{ slug: "sherpa", name: "Social Sherpa", description: null, domains: ["sherpa.com"] }],
      people: [],
      openTasks: [{ title: "Send deck", status: "todo" }],
      messages: [
        { direction: "outbound", from_name: "Nitya", from_email: "nitya@sherpa.com", to_emails: ["c@acme.com"], sent_at: "2026-12-05T10:00:00Z", body_text: "Here you go", isNew: false },
        { direction: "inbound", from_name: "Client", from_email: "c@acme.com", to_emails: ["nitya@sherpa.com"], sent_at: "2026-12-06T06:00:00Z", body_text: "Can we get a 10% discount?", isNew: true },
      ],
    });
    expect(out).toContain("Now: Sun, 6 Dec 2026");
    expect(out).toContain("Nitya (nitya@sherpa.com)");
    expect(out).toContain("[NEW] Sun, 6 Dec 2026, 11:30 — Client <c@acme.com>");
    expect(out).toContain("- [todo] Send deck");
    expect(out).toContain("(none yet: do not suggest delegates)");
  });
});

describe("shared inboxes", () => {
  it("detects shared inboxes by mailbox type or company address", async () => {
    const { isSharedInbox } = await import("../src/lib/brain/extract-prompt");
    expect(isSharedInbox("contact@sherpa.social")).toBe(true);
    expect(isSharedInbox("Contact@prospicience.in", "shared")).toBe(true);
    expect(isSharedInbox("nitya@ved.us")).toBe(false);
  });
  it("labels outbound mail as possibly from a teammate", () => {
    const out = renderThreadForExtraction({
      now: new Date("2026-12-06T07:00:00Z"),
      timezone: "Asia/Calcutta",
      accountEmail: "contact@sherpa.social",
      sharedInbox: true,
      defaultBusinessSlug: "sherpa",
      subject: "Hi",
      businesses: [],
      people: [],
      openTasks: [],
      messages: [
        { direction: "outbound", from_name: null, from_email: "contact@sherpa.social", to_emails: ["c@acme.com"], sent_at: "2026-12-05T10:00:00Z", body_text: "Done", isNew: true },
      ],
    });
    expect(out).toContain("Nitya or a teammate (contact@sherpa.social)");
    expect(out).toContain("shared inbox");
  });
});

describe("open tasks across inboxes", () => {
  it("lists every open task with a ref so reminders can update it instead of duplicating", () => {
    const out = renderThreadForExtraction({
      now: new Date("2026-12-06T10:00:00Z"),
      timezone: "Asia/Calcutta",
      accountEmail: "nitya@umat.in",
      defaultBusinessSlug: "personal",
      subject: "Gentle reminder: invoice",
      messages: [],
      businesses: [],
      people: [],
      openTasks: [
        { ref: "T1", title: "Pay the CA invoice", status: "inbox", due: "2026-12-07T12:30:00Z", fromThisThread: false },
        { ref: "T2", title: "Send deck", status: "todo", due: null, fromThisThread: true },
      ],
    });
    expect(out).toContain("Open tasks already captured (all inboxes):");
    expect(out).toMatch(/- T1 \[inbox\] Pay the CA invoice \(due .*7 Dec 2026/);
    expect(out).toContain("- T2 [todo] Send deck (from this thread)");
  });

  it("tells the model to route reminders to updates", () => {
    expect(EXTRACTION_SYSTEM_PROMPT).toMatch(/Reminders, chasers/);
    expect(EXTRACTION_SYSTEM_PROMPT).toMatch(/go in updates against that task/);
  });
});
