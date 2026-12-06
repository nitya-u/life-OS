import "server-only";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { adminClient } from "../supabase/admin";
import { indexItem } from "../search-index";
import { env } from "../env";
import { claude, FALLBACK } from "./claude";
import { dueToTimestamp, EXTRACTION_SYSTEM_PROMPT, isSharedInbox, renderThreadForExtraction } from "./extract-prompt";

export const ExtractionSchema = z.object({
  thread_summary: z.string().describe("One sentence: what this thread is about and where it stands."),
  thread_status: z
    .enum(["needs_reply", "waiting", "fyi", "done"])
    .describe("needs_reply: Nitya owes a reply. waiting: ball is in someone else's court. fyi: nothing to do. done: closed."),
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
  ),
});
export type Extraction = z.infer<typeof ExtractionSchema>;

const CONFIDENCE = { high: 0.9, medium: 0.65, low: 0.4 } as const;

/** Runs extraction on every thread that has messages waiting. Returns the number of tasks created. */
export async function extractPending(limitThreads = 15): Promise<{ threads: number; tasks: number; failed: number }> {
  const db = adminClient();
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
        .eq("extraction_status", "pending");
    }
  }
  return { threads: threadIds.length, tasks, failed };
}

export async function extractThread(threadId: string): Promise<number> {
  const db = adminClient();
  const [{ data: thread }, { data: messages }, { data: businesses }, { data: people }, { data: openTasks }] =
    await Promise.all([
      db.from("threads").select("id, subject, business_id, account_id, connected_accounts(external_account_id, business_id, mailbox_type)").eq("id", threadId).single(),
      db.from("messages").select("id, direction, from_name, from_email, to_emails, sent_at, body_text, extraction_status").eq("thread_id", threadId).order("sent_at", { ascending: true }),
      db.from("businesses").select("id, slug, name, description, domains").eq("active", true),
      db.from("people").select("id, name, emails, role, strengths, can_delegate_to, businesses(slug)").eq("can_delegate_to", true),
      db.from("tasks").select("title, status").eq("source_thread_id", threadId).not("status", "in", "(done,dropped)"),
    ]);
  if (!thread || !messages?.length) return 0;
  const newIds = messages.filter((m) => m.extraction_status === "pending").map((m) => m.id);
  if (!newIds.length) return 0;

  const account = thread.connected_accounts as unknown as { external_account_id: string; mailbox_type: string | null } | null;
  const userContent = renderThreadForExtraction({
    now: new Date(),
    timezone: env.timezone,
    accountEmail: account?.external_account_id ?? "unknown",
    sharedInbox: account ? isSharedInbox(account.external_account_id, account.mailbox_type) : false,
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
    openTasks: openTasks ?? [],
  });

  const response = await claude().beta.messages.parse({
    model: env.claudeModel(),
    max_tokens: 16000,
    ...FALLBACK,
    output_config: { effort: "low", format: betaZodOutputFormat(ExtractionSchema) },
    system: EXTRACTION_SYSTEM_PROMPT,
    messages: [{ role: "user", content: userContent }],
  });

  if (response.stop_reason === "refusal" || !response.parsed_output) {
    throw new Error(`No extraction (stop_reason=${response.stop_reason})`);
  }
  const result = response.parsed_output;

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

  await db.from("threads").update({ status: result.thread_status, summary: result.thread_summary }).eq("id", threadId);
  await db
    .from("messages")
    .update({ extraction_status: "done", extracted_at: new Date().toISOString() })
    .in("id", newIds);
  return result.tasks.length;
}
