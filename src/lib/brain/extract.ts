import "server-only";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { adminClient } from "../supabase/admin";
import { indexItem } from "../search-index";
import { env } from "../env";
import { claude, FALLBACK } from "./claude";
import { dueToTimestamp, EXTRACTION_SYSTEM_PROMPT, isSharedInbox, pickCandidateTasks, renderExtractionParts, senderKey, skipReason } from "./extract-prompt";
import { searchEverything } from "../search-index";

const PrescreenSchema = z.object({
  needs_full_read: z.boolean().describe("True if this email could create a task for Nitya, update or finish one of the listed open tasks, or needs a reply from him. False only when it is plainly none of those."),
  reason: z.string().describe("Why, in under 15 words."),
});

const PRESCREEN_SYSTEM = `You screen email for Nitya, who runs several businesses. Decide whether the NEW messages in this thread need a careful read.
Say true if they might: ask Nitya (or his company inbox) to do, decide, pay, sign, send or reply to something; set or move a deadline; remind about, change or complete one of the open tasks listed; or carry meeting notes or automated mail (billing, renewals, notes) with action items.
Say false only for mail that plainly needs nothing: newsletters, promotions, receipts for things already done, pure FYI, or threads where he was the last to write and nothing new came back.
When unsure, say true.`;

/** The cheap model's verdict. Never throws: the trial must not affect email reading. */
async function prescreenVerdict(thread: string) {
  try {
    const r = await claude("email-prescreen").beta.messages.parse({
      model: "claude-haiku-5-5",
      // Room to spare: at 300 the answer was cut mid-JSON on 3 of the first 7 mails (9 Dec).
      max_tokens: 2000,
      output_config: { format: betaZodOutputFormat(PrescreenSchema) },
      system: PRESCREEN_SYSTEM,
      messages: [{ role: "user", content: thread }],
    });
    return r.parsed_output ?? null;
  } catch (err) {
    console.error("prescreen shadow failed", String((err as Error).message ?? err).slice(0, 200));
    return null;
  }
}

export const ExtractionSchema = z.object({
  thread_summary: z.string().describe("One sentence: what this thread is about and where it stands."),
  thread_status: z
    .enum(["needs_reply", "waiting", "fyi", "done"])
    .describe("needs_reply: Nitya owes a reply. waiting: ball is in someone else's court. fyi: nothing to do. done: closed."),
  updates: z
    .array(
      z.object({
        task_ref: z.string().describe("Ref of an existing open task (e.g. 'T3') that a NEW message is about: a reminder, follow-up, chaser or change."),
        note: z.string().describe("One line on what's new, e.g. 'Second reminder from the CA; late fee now applies'."),
        due_date: z.string().nullable().describe("New YYYY-MM-DD only if the message sets or moves the deadline."),
        due_time: z.string().nullable().describe("HH:MM 24h, or null."),
        priority: z.enum(["1", "2", "3", "4"]).nullable().describe("New priority only if the message makes it more urgent, else null."),
        completed: z.boolean().describe("True only if the message clearly shows the task is finished (payment confirmed, document received, question answered)."),
      }),
    )
    .describe("Existing open tasks that the NEW messages remind about, update or complete. Use this instead of creating a duplicate."),
  tasks: z.array(
    z.object({
      title: z.string().describe("Imperative, under 80 characters, e.g. 'Send Acme the revised pricing deck'."),
      details: z.string().nullable().describe("Context needed to act without reopening the email. Null if the title says it all."),
      business_slug: z.string().nullable().describe("Slug from the businesses list, or null if unclear."),
      due_date: z.string().nullable().describe("YYYY-MM-DD in Nitya's timezone, only if a date is stated or clearly implied."),
      due_time: z.string().nullable().describe("HH:MM 24h if a time is stated, else null."),
      priority: z.enum(["1", "2", "3", "4"]).describe("1 urgent (today or blocking money/a client), 2 this week, 3 normal, 4 someday."),
      owner: z
        .enum(["me", "delegate", "someone_else"])
        .describe("me: Nitya should do it. delegate: a team member should. someone_else: the other party committed to it (track it)."),
      suggested_delegate_email: z.string().nullable().describe("Email of a team member from the people list, only when owner is delegate."),
      delegate_reason: z.string().nullable().describe("Why that person, in a few words."),
      source_quote: z.string().describe("The exact sentence from the email that creates this task."),
      confidence: z.enum(["high", "medium", "low"]),
    }),
  ).describe("Only genuinely NEW work that no existing open task covers."),
});
export type Extraction = z.infer<typeof ExtractionSchema>;

const CONFIDENCE = { high: 0.9, medium: 0.65, low: 0.4 } as const;

/** Runs extraction on every thread that has messages waiting. Returns the number of tasks created. */
export async function extractPending(limitThreads = 15): Promise<{ threads: number; tasks: number; failed: number }> {
  const db = adminClient();
  // Claims older than 10 minutes belong to a run that died; hand them back.
  await db
    .from("messages")
    .update({ extraction_status: "pending" })
    .eq("extraction_status", "processing")
    .lt("extracted_at", new Date(Date.now() - 10 * 60 * 1000).toISOString());
  const { data: pending, error } = await db
    .from("messages")
    .select("thread_id")
    .eq("extraction_status", "pending")
    .order("sent_at", { ascending: true })
    .limit(200);
  if (error) throw error;
  const threadIds = [...new Set((pending ?? []).map((p) => p.thread_id))].slice(0, limitThreads);

  let tasks = 0;
  let failed = 0;
  for (const threadId of threadIds) {
    try {
      tasks += await extractThread(threadId);
    } catch (err) {
      failed++;
      console.error("extraction failed", threadId, err);
      await db
        .from("messages")
        .update({ extraction_status: "failed", extracted_at: new Date().toISOString() })
        .eq("thread_id", threadId)
        .eq("extraction_status", "processing");
    }
  }
  return { threads: threadIds.length, tasks, failed };
}

/** Marks this thread's pending messages as ours. Returns the claimed ids (empty if another run got there first). */
async function claimMessages(threadId: string): Promise<string[]> {
  const { data } = await adminClient()
    .from("messages")
    .update({ extraction_status: "processing", extracted_at: new Date().toISOString() })
    .eq("thread_id", threadId)
    .eq("extraction_status", "pending")
    .select("id");
  return (data ?? []).map((r) => r.id as string);
}

/** Open tasks considered for matching; only the ones that could match this email are sent to the model. */
const OPEN_TASK_LIMIT = 300;
const CANDIDATE_TASKS = 30;
/** Nitya (7 Dec): only mail from the last week becomes work; older work lives in ClickUp. */
export const MAX_MAIL_AGE_DAYS = 7;
const AUTOMATED_SENDER = /(no-?reply|noreply|mailer-daemon|notifications?@|billing@|gemini-notes@|comments-noreply@|calendar-notification@)/i;

/** True when the account is only on CC (not To) of every new inbound message: someone keeping Nitya in the loop. */
export function onlyCopied(account: string, msgs: { direction: string; to_emails: string[]; cc_emails?: string[] | null }[]): boolean {
  const me = account.toLowerCase();
  const inbound = msgs.filter((m) => m.direction !== "outbound");
  if (!inbound.length || !me.includes("@")) return false;
  return inbound.every((m) => !m.to_emails.some((e) => e.toLowerCase().includes(me)) && (m.cc_emails ?? []).some((e) => e.toLowerCase().includes(me)));
}

/** Rules the model's thread_status must obey: Nitya can't owe a reply to a robot, a meeting, his own last message or a CC. */
export function settleThreadStatus(status: string, t: { source?: string | null; lastDirection?: string; lastFrom?: string | null; ccOnly: boolean }): string {
  if (status !== "needs_reply") return status;
  if (t.lastDirection === "outbound") return "waiting";
  if (t.source === "meeting" || t.ccOnly || AUTOMATED_SENDER.test(t.lastFrom ?? "")) return "fyi";
  return status;
}

export async function extractThread(threadId: string): Promise<number> {
  const db = adminClient();
  const claimed = await claimMessages(threadId);
  if (!claimed.length) return 0;
  const [{ data: thread }, { data: messages }, { data: businesses }, { data: people }, { data: openTasks }, { data: lessons }] =
    await Promise.all([
      db.from("threads").select("id, subject, source, business_id, account_id, connected_accounts(external_account_id, business_id, mailbox_type)").eq("id", threadId).single(),
      db.from("messages").select("id, direction, from_name, from_email, to_emails, cc_emails, sent_at, body_text, labels, extraction_status").eq("thread_id", threadId).order("sent_at", { ascending: true }),
      db.from("businesses").select("id, slug, name, description, domains").eq("active", true),
      db.from("people").select("id, name, emails, role, strengths, can_delegate_to, businesses(slug)").eq("can_delegate_to", true),
      // Every open task, not just this thread's: reminders often arrive as a fresh email.
      db
        .from("tasks")
        .select("id, title, status, due_at, source_thread_id, related_thread_ids, details, priority, threads:threads!tasks_source_thread_id_fkey(participants)")
        .not("status", "in", "(done,dropped)")
        .order("created_at", { ascending: false })
        .limit(OPEN_TASK_LIMIT),
      // What Nitya has taught Martha about what is and isn't a task.
      db.from("martha_notes").select("body").eq("active", true).in("kind", ["preference", "habit", "pattern", "meaning"]).order("created_at", { ascending: false }).limit(40),
    ]);
  if (!thread || !messages?.length) return 0;
  const newIds = claimed;
  const fresh = messages.filter((m) => newIds.includes(m.id));
  const account0 = thread.connected_accounts as unknown as { external_account_id: string } | null;
  const ccOnly = onlyCopied(account0?.external_account_id ?? "", fresh);
  const last = messages[messages.length - 1];

  // Old mail is context, not work: skip the model entirely.
  const cutoff = Date.now() - MAX_MAIL_AGE_DAYS * 86_400_000;
  if (fresh.every((m) => new Date(m.sent_at).getTime() < cutoff)) {
    await db.from("messages").update({ extraction_status: "skipped", extracted_at: new Date().toISOString() }).in("id", newIds);
    await db.from("threads").update({ status: "fyi" }).eq("id", threadId).eq("status", "needs_reply");
    return 0;
  }

  const hasOpenTask = (openTasks ?? []).some((t) => t.source_thread_id === threadId || (t.related_thread_ids as string[]).includes(threadId));
  const skip = skipReason(fresh, { ccOnly, hasOpenTask });
  if (skip) {
    await db.from("messages").update({ extraction_status: "skipped", extracted_at: new Date().toISOString() }).in("id", newIds);
    await db.from("threads").update({ status: "fyi" }).eq("id", threadId).eq("status", "needs_reply");
    return 0;
  }

  const account = thread.connected_accounts as unknown as { external_account_id: string; mailbox_type: string | null } | null;

  // Only the open tasks this email could be about go to the model: same thread, same sender, and
  // the closest by meaning. If the search is down, fall back to the newest tasks rather than none.
  const inbound = fresh.filter((m) => m.direction !== "outbound");
  const senderKeys = new Set(inbound.map((m) => senderKey(m.from_email)).filter(Boolean));
  const mailText = fresh.map((m) => m.body_text ?? "").join("\n");
  let semanticIds: string[] = [];
  try {
    const hits = await searchEverything(`${thread.subject ?? ""} ${mailText}`.slice(0, 400), { limit: 25, tables: ["tasks"] });
    semanticIds = hits.map((h) => h.source_id);
  } catch (err) {
    console.error("extract: task search failed, using word match only", String((err as Error).message ?? err));
  }
  const allOpen = (openTasks ?? []).map((t) => {
    const parts = ((t.threads as unknown as { participants: { email: string }[] | null } | null)?.participants ?? []) as { email: string }[];
    return {
      ...t,
      fromThisThread: t.source_thread_id === threadId || (t.related_thread_ids as string[]).includes(threadId),
      sameSender: parts.some((p) => senderKeys.has(senderKey(p.email))),
    };
  });
  const candidates = pickCandidateTasks(allOpen, { subject: thread.subject, senders: inbound.map((m) => m.from_email), text: mailText }, semanticIds, CANDIDATE_TASKS);

  const prompt = renderExtractionParts({
    now: new Date(),
    timezone: env.timezone,
    accountEmail: account?.external_account_id ?? "unknown",
    sharedInbox: account ? isSharedInbox(account.external_account_id, account.mailbox_type) : false,
    ccOnly,
    defaultBusinessSlug: businesses?.find((b) => b.id === thread.business_id)?.slug ?? null,
    subject: thread.subject,
    messages: messages.slice(-8).map((m) => ({ ...m, isNew: newIds.includes(m.id) })),
    businesses: businesses ?? [],
    people: (people ?? []).map((p) => ({
      name: p.name,
      emails: p.emails,
      role: p.role,
      strengths: p.strengths,
      business: (p.businesses as unknown as { slug: string } | null)?.slug ?? null,
    })),
    openTasks: candidates.map((t, i) => ({ ref: `T${i + 1}`, title: t.title, status: t.status, due: t.due_at, fromThisThread: t.fromThisThread })),
    openTasksNote:
      candidates.length < allOpen.length
        ? `The ${candidates.length} open tasks most likely to relate to this email, out of ${allOpen.length} open across all inboxes`
        : undefined,
  });

  // Silent trial (audit item 2): a cheap model gives its own verdict alongside the full read.
  const prescreen = env.prescreenShadow() ? prescreenVerdict(prompt.thread) : null;

  const lessonText = lessons?.length ? `\n\n<lessons>\n${lessons.map((l) => `- ${l.body}`).join("\n")}\n</lessons>` : "";
  const response = await claude("email-reading").beta.messages.parse({
    model: env.emailModel(),
    max_tokens: 16000,
    ...FALLBACK,
    // Medium effort: matching a reminder to the right existing task needs some judgment.
    output_config: { effort: "medium", format: betaZodOutputFormat(ExtractionSchema) },
    // Rules, lessons, businesses and team stay the same for hours, so they sit behind a one-hour
    // cache (mail rarely arrives twice inside the default five minutes). The open tasks and the
    // thread change every call and stay outside it.
    system: [{ type: "text", text: `${EXTRACTION_SYSTEM_PROMPT}${lessonText}\n\n${prompt.shared}`, cache_control: { type: "ephemeral", ttl: "1h" } }],
    messages: [{ role: "user", content: prompt.thread }],
  });

  if (response.stop_reason === "refusal" || !response.parsed_output) {
    throw new Error(`No extraction (stop_reason=${response.stop_reason})`);
  }
  const result = response.parsed_output;

  if (prescreen) {
    const verdict = await prescreen;
    if (verdict) {
      const { error: shadowError } = await db.from("email_prescreen_shadow").insert({
        thread_id: threadId,
        message_id: newIds[newIds.length - 1],
        haiku_needs_read: verdict.needs_full_read,
        haiku_reason: verdict.reason.slice(0, 300),
        full_found: result.tasks.length > 0 || result.updates.length > 0 || result.thread_status === "needs_reply",
        full_tasks: result.tasks.length,
        full_updates: result.updates.length,
        full_status: result.thread_status,
      });
      if (shadowError) console.error("prescreen shadow: not saved", shadowError.message);
    }
  }

  const slugToId = new Map((businesses ?? []).map((b) => [b.slug, b.id]));
  const emailToPerson = new Map<string, string>();
  for (const p of people ?? []) for (const e of p.emails) emailToPerson.set(e.toLowerCase(), p.id);
  const lastNew = newIds[newIds.length - 1];

  if (result.tasks.length) {
    const { data: inserted, error } = await db
      .from("tasks")
      .insert(
        result.tasks.map((t) => ({
          title: t.title,
          details: t.details,
          business_id: (t.business_slug && slugToId.get(t.business_slug)) || thread.business_id,
          status: "inbox",
          priority: Number(t.priority),
          due_at: dueToTimestamp(t.due_date, t.due_time),
          owner: t.owner,
          suggested_delegate_id: t.suggested_delegate_email ? emailToPerson.get(t.suggested_delegate_email.toLowerCase()) ?? null : null,
          delegate_reason: t.delegate_reason,
          source_thread_id: threadId,
          source_message_id: lastNew,
          source_quote: t.source_quote,
          confidence: CONFIDENCE[t.confidence],
          created_by: "brain",
        })),
      )
      .select("id, title, details, business_id, created_at");
    if (error) throw error;
    for (const t of inserted ?? []) {
      await indexItem({ source: "tasks", sourceId: t.id, businessId: t.business_id, occurredAt: t.created_at, text: `Task: ${t.title}\n${t.details ?? ""}` });
    }
  }

  const byRef = new Map(candidates.map((t, i) => [`T${i + 1}`, t]));
  const today = new Intl.DateTimeFormat("en-GB", { timeZone: env.timezone, day: "numeric", month: "short" }).format(new Date());
  for (const u of result.updates) {
    const task = byRef.get(u.task_ref.trim().toUpperCase());
    if (!task) continue;
    const due = dueToTimestamp(u.due_date, u.due_time);
    const related = new Set([...(task.related_thread_ids as string[]), ...(task.source_thread_id === threadId ? [] : [threadId])]);
    await db
      .from("tasks")
      .update({
        details: [task.details, `${today}: ${u.note}`].filter(Boolean).join("\n"),
        ...(due ? { due_at: due } : {}),
        ...(u.priority && Number(u.priority) < task.priority ? { priority: Number(u.priority) } : {}),
        ...(u.completed ? { status: "done", completed_at: new Date().toISOString(), closed_by: "martha", closed_reason: u.note } : {}),
        related_thread_ids: [...related],
      })
      .eq("id", task.id);
  }

  const status = settleThreadStatus(result.thread_status, { source: (thread as { source?: string }).source, lastDirection: last?.direction, lastFrom: last?.from_email, ccOnly });
  await db.from("threads").update({ status, summary: result.thread_summary }).eq("id", threadId);
  await db
    .from("messages")
    .update({ extraction_status: "done", extracted_at: new Date().toISOString() })
    .in("id", newIds);
  return result.tasks.length;
}
