/** Prompt text and pure helpers for task extraction (no I/O, so they're unit-testable). */

export const EXTRACTION_SYSTEM_PROMPT = `You are the capture layer of Nitya's personal operating system. Nitya runs several businesses and gets work asked of him across many inboxes. Things asked in email that never get logged never get done or delegated; your job is to make sure every real ask becomes a task.

Read the email thread and return:
- tasks: every concrete action created by the NEW messages (marked [NEW]). Earlier messages are context only.
- thread_status and thread_summary for the whole thread.

What counts as a task:
- Something someone asks Nitya or his team to do, decide, send, review, pay, or reply to with substance.
- A commitment Nitya made in an outbound message ("I'll send it Friday") — owner "me".
- A commitment the other party made that Nitya will want to chase ("we'll get you the contract by Monday") — owner "someone_else".

What does not:
- Pleasantries, thanks, FYIs, newsletters, receipts and automated notifications unless they demand an action (e.g. a failed payment, a renewal deadline).
- Anything already covered by an open task in the list, from this thread or any other. Reminders, chasers ("gentle reminder", "following up"), resent invoices and repeat notifications about the same thing go in updates against that task, never in tasks. Match on substance (same payee, same filing, same period, same deliverable), not wording. Different periods are different tasks: October's GST challan is not November's.
- An ask that a later outbound message in the thread has already answered or handled. Only create a task from that reply if it promised further action.

CC: when the context says Nitya is only on CC, he is being kept in the loop. Assume the people on To own it: outgoing invoices, payment follow-ups, filings and project updates his team sends with him copied are NOT his tasks. Create a task for him only if the message names him and asks him personally for something. thread_status is then "fyi" or "waiting", never "needs_reply".

needs_reply means a person wrote to Nitya directly and is waiting on his answer. Meeting notes, calendar invites, automated notices, document comments and threads where Nitya sent the last message are never needs_reply.

Shared inboxes: when the context says the inbox is shared, outbound messages may have been sent by a teammate, not Nitya. A teammate's reply counts as handled. A commitment a teammate made goes to owner "someone_else", not "me".

Delegation: when a task is routine operational work that matches a team member's role or strengths, set owner "delegate" and suggest that person by email. Client relationships, money decisions and anything only Nitya can decide stay with "me". Only suggest people from the list given.

Dates: convert relative dates ("tomorrow", "end of week", "Thursday") using the current date and timezone given. EOW means Friday. Leave due_date null when no date is stated or clearly implied.

Never copy passwords, one-time codes, ID numbers, policy numbers or account numbers into any field. Refer to them generically ("the policy number in the email").

Use updates also when a NEW message changes an open task's deadline or urgency, or clearly shows it is finished (mark completed). Receipts, "payment received", successful charges and renewal or subscription confirmations are exactly such messages: always check them against the open tasks and mark the matching task completed, even though they create no task themselves.

Lessons: <lessons> holds things Nitya has taught you (e.g. "subscription renewal notices from X aren't tasks", "invoices from Y are auto-paid"). Follow them over the rules above.

Most threads produce zero or one task. Return an empty tasks array when nothing needs doing.`;

export type RenderMessage = {
  direction: string;
  from_name: string | null;
  from_email: string | null;
  to_emails: string[];
  cc_emails?: string[] | null;
  sent_at: string;
  body_text: string | null;
  isNew: boolean;
};

export type ExtractionInput = {
  now: Date;
  timezone: string;
  accountEmail: string;
  sharedInbox?: boolean;
  ccOnly?: boolean;
  defaultBusinessSlug: string | null;
  subject: string | null;
  messages: RenderMessage[];
  businesses: { slug: string; name: string; description: string | null; domains: string[] }[];
  people: { name: string; emails: string[]; role: string | null; strengths: string | null; business: string | null }[];
  openTasks: { ref?: string; title: string; status: string; due?: string | null; fromThisThread?: boolean }[];
};

/** Earlier messages are context only, so they get a shorter allowance than new ones. */
const NEW_BODY_CHARS = 6000;
const OLD_BODY_CHARS = 1500;

/**
 * Drops the quoted copy of earlier mail that a reply carries ("On Mon, X wrote:" and the "> " lines).
 * The earlier messages are already in the thread, so the quote only costs tokens. Forwards (Gmail's
 * "Forwarded message", Outlook's "From: … Sent: …") are kept: there the old text is the ask.
 */
export function stripQuoted(body: string): string {
  const lines = body.split(/\r?\n/);
  const cut = lines.findIndex(
    (l, i) =>
      /^On .{6,200}wrote:\s*$/.test(l.trim()) ||
      (l.startsWith(">") && lines.slice(i).every((x) => !x.trim() || x.startsWith(">"))),
  );
  const kept = (cut > 0 ? lines.slice(0, cut) : lines).filter((l) => !l.startsWith(">"));
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim() || body.trim();
}

/**
 * The prompt in parts. `team` (businesses, people) changes rarely; `tasks` (every open task) changes
 * whenever a task is added or closed; `thread` (time, inbox, the mail itself) changes every call.
 * `shared` is team + tasks, the part that is the same for every thread at a given moment.
 */
export function renderExtractionParts(input: ExtractionInput): { team: string; tasks: string; shared: string; thread: string } {
  const fmt = (d: Date | string) =>
    new Intl.DateTimeFormat("en-GB", {
      timeZone: input.timezone,
      weekday: "short",
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(d));

  const businesses = input.businesses
    .map((b) => `- ${b.slug}: ${b.name}${b.description ? ` (${b.description})` : ""}${b.domains.length ? ` [domains: ${b.domains.join(", ")}]` : ""}`)
    .join("\n");
  const people = input.people.length
    ? input.people
        .map((p) => `- ${p.name} <${p.emails[0] ?? "no email"}>${p.role ? `, ${p.role}` : ""}${p.business ? ` @${p.business}` : ""}${p.strengths ? `. Good for: ${p.strengths}` : ""}`)
        .join("\n")
    : "(none yet: do not suggest delegates)";
  const open = input.openTasks.length
    ? input.openTasks.map((t) => `- ${t.ref ? `${t.ref} ` : ""}[${t.status}] ${t.title}${t.due ? ` (due ${fmt(t.due)})` : ""}`).join("\n")
    : "(none)";
  const ours = input.openTasks.filter((t) => t.fromThisThread);
  const thread = input.messages
    .map((m) => {
      const sender = input.sharedInbox ? "Nitya or a teammate" : "Nitya";
      const who = m.direction === "outbound" ? `${sender} (${m.from_email})` : `${m.from_name ?? ""} <${m.from_email ?? "?"}>`;
      const body = stripQuoted(m.body_text ?? "").slice(0, m.isNew ? NEW_BODY_CHARS : OLD_BODY_CHARS);
      return `${m.isNew ? "[NEW] " : ""}${fmt(m.sent_at)} — ${who} → ${m.to_emails.join(", ")}${m.cc_emails?.length ? ` (cc ${m.cc_emails.join(", ")})` : ""}\n${body}`;
    })
    .join("\n\n---\n\n");

  const team = `<context>
Businesses:
${businesses}

Team members who can take delegated work:
${people}
</context>`;
  const tasks = `<open_tasks>
Open tasks already captured (all inboxes):
${open}
</open_tasks>`;
  const shared = `${team}\n\n${tasks}`;

  const head = `<thread_context>
Now: ${fmt(input.now)} (${input.timezone})
Inbox this arrived in: ${input.accountEmail}${input.sharedInbox ? " (shared inbox: Nitya and teammates reply from it)" : ""}${input.ccOnly ? "\nNitya is only on CC of the new messages (not To)." : ""}
Default business for this inbox: ${input.defaultBusinessSlug ?? "unknown"}${ours.length ? `\nOpen tasks from this thread: ${ours.map((t) => t.ref ?? t.title).join(", ")}` : ""}
</thread_context>`;

  return {
    team,
    tasks,
    shared,
    thread: `${head}

<thread subject="${(input.subject ?? "(no subject)").replace(/"/g, "'")}">
${thread}
</thread>`,
  };
}

/** The whole prompt as one string (tests and debugging). */
export function renderThreadForExtraction(input: ExtractionInput): string {
  const { shared, thread } = renderExtractionParts(input);
  return `${shared}\n\n${thread}`;
}

/** Gmail's Promotions and Social tabs: marketing and notifications, never work. */
const BULK_LABELS = ["CATEGORY_PROMOTIONS", "CATEGORY_SOCIAL"];

/**
 * Mail Martha can file without reading it with the model (Nitya, 9 Dec: cut email-reading cost).
 * - CC-only mail that never names Nitya and has no open task from this thread: his team owns it (his rule, 8 Dec).
 * - Promotions/Social tab mail.
 * Returns why, or null when the model should read it.
 */
export function skipReason(
  fresh: { body_text: string | null; labels?: string[] | null; direction: string }[],
  t: { ccOnly: boolean; hasOpenTask: boolean },
): "cc_only" | "bulk" | null {
  const inbound = fresh.filter((m) => m.direction !== "outbound");
  if (!inbound.length || t.hasOpenTask) return null;
  if (inbound.every((m) => (m.labels ?? []).some((l) => BULK_LABELS.includes(l)))) return "bulk";
  if (t.ccOnly && !inbound.some((m) => /\bnitya\b/i.test(m.body_text ?? ""))) return "cc_only";
  return null;
}

/** Company inboxes several people reply from. Outlook shared mailboxes are flagged; Google ones are plain accounts, so go by address. */
export function isSharedInbox(email: string, mailboxType?: string | null): boolean {
  if (mailboxType === "shared") return true;
  return /^(contact|info|hello|team|support|admin|office)@/i.test(email);
}

/** Turns a YYYY-MM-DD (+ optional HH:MM) in IST into an ISO timestamp. Date-only means end of that day. */
export function dueToTimestamp(date: string | null, time: string | null, offset = "+05:30"): string | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const t = time && /^\d{2}:\d{2}$/.test(time) ? `${time}:00` : "18:00:00";
  const d = new Date(`${date}T${t}${offset}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
