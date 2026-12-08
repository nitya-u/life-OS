/** Pure rules for "is Nitya still owing a reply on this thread?" (unit-tested, no I/O). */

export type Msg = { thread_id: string; direction: string; from_email: string | null; to_emails: string[] | null; cc_emails: string[] | null; sent_at: string; subject?: string | null };
export type OwedThread = { id: string; source: string; account_id: string | null; external_id: string | null; subject: string | null; last_message_at: string | null };
export type Verdict = { status: "waiting" | "fyi" | "done"; kind: string; reason: string };

/** Mail-merge and service senders: nobody is waiting on Nitya there. */
export const ROBOT_SENDER =
  /^(no-?reply|do-?not-?reply|noreply|notifications?|notify|alerts?|mailer-daemon|billing|invoices?|receipts?|hello|support|news|newsletter|updates?|accounts?|statements?|service|calendar-notification|comments-noreply|gemini-notes|drive-shares-dm-noreply)[@+.-]/i;

/** Nitya's rule (7 Dec): mail older than a week isn't work any more; older work lives in ClickUp. */
export const REPLY_WINDOW_DAYS = 7;

const STOP = new Set(["re", "fw", "fwd", "the", "and", "for", "with", "your", "from", "this", "that", "meeting", "call", "update", "subject", "regarding", "need", "first", "set", "follow"]);
export const subjectWords = (s: string | null | undefined) =>
  new Set(
    (s ?? "")
      .toLowerCase()
      .replace(/^(\s*(re|fw|fwd|aw)\s*:\s*)+/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .split(" ")
      .filter((w) => w.length >= 4 && !STOP.has(w)),
  );

const fmt = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Calcutta", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
const domain = (e: string) => e.split("@")[1] ?? "";

export function replySettlement(
  t: OwedThread,
  msgs: Msg[],
  tasks: { status: string; closed_by: string | null }[],
  sent: Msg[],
  ctx: { mine: Set<string>; ownDomains: Set<string>; now: number },
): Verdict | null {
  const sorted = [...msgs].sort((a, b) => a.sent_at.localeCompare(b.sent_at));
  const isMine = (m: Msg) => m.direction === "outbound" || ctx.mine.has((m.from_email ?? "").toLowerCase());
  const lastIn = [...sorted].reverse().find((m) => !isMine(m));
  const lastOut = [...sorted].reverse().find(isMine);
  if (!lastIn) return { status: "waiting", kind: "no_inbound", reason: "Only your own messages in this thread" };
  if (lastOut && lastOut.sent_at > lastIn.sent_at) return { status: "waiting", kind: "same_thread", reason: `You replied ${fmt(lastOut.sent_at)}` };

  // Every task Martha made from this thread is closed: whatever was asked got handled (often on WhatsApp or a call).
  if (tasks.length && tasks.every((x) => x.status === "done" || x.status === "dropped"))
    return { status: "done", kind: "task_closed", reason: "You closed the task from this thread" };

  if (ROBOT_SENDER.test(lastIn.from_email ?? "")) return { status: "fyi", kind: "robot", reason: "Automated sender, nobody is waiting" };
  if (ctx.now - new Date(lastIn.sent_at).getTime() > REPLY_WINDOW_DAYS * 86_400_000)
    return { status: "fyi", kind: "stale", reason: `Older than ${REPLY_WINDOW_DAYS} days` };

  if (t.source !== "gmail" && t.source !== "outlook") return null;

  // A reply sent somewhere else: another account, a fresh email, a forward. Match on who it went to.
  const them = new Set(
    sorted
      .filter((m) => !isMine(m))
      .map((m) => (m.from_email ?? "").toLowerCase())
      .filter((e) => e.includes("@") && !ctx.mine.has(e)),
  );
  const words = subjectWords(t.subject);
  for (const s of sent) {
    if (s.thread_id === t.id || s.sent_at <= lastIn.sent_at) continue;
    const to = [...(s.to_emails ?? []), ...(s.cc_emails ?? [])].map((e) => e.toLowerCase());
    const hit = to.find((e) => them.has(e));
    if (!hit) continue;
    // Nitya mails his own team all day; for them the subject must also be about the same thing.
    const internal = ctx.ownDomains.has(domain(hit));
    const overlap = [...subjectWords(s.subject)].some((w) => words.has(w));
    if (internal && !overlap) continue;
    return { status: "waiting", kind: "elsewhere", reason: `You wrote to ${hit} ${fmt(s.sent_at)}${s.from_email ? ` from ${s.from_email}` : ""}` };
  }
  return null;
}
