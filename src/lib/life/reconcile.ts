import "server-only";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { adminClient } from "@/lib/supabase/admin";
import { searchEverything } from "@/lib/search-index";
import { claude, FALLBACK } from "@/lib/brain/claude";
import { env } from "@/lib/env";

/**
 * Looks FORWARD from each open task: did a later email (a receipt, a renewal confirmation,
 * "payment received", a reply that handled it) already close it? Extraction only sees mail
 * in arrival order, so a confirmation processed before its reminder never closed anything.
 */
const VerdictSchema = z.object({
  verdicts: z.array(
    z.object({
      task_ref: z.string(),
      resolved: z.boolean().describe("True only when a later message clearly shows this exact task is finished or no longer needed."),
      evidence: z.string().nullable().describe("One short line naming the later message that closes it, e.g. 'Anthropic renewal receipt, 4 Dec'. Null if not resolved."),
    }),
  ),
});

const SYSTEM = `You check whether Nitya's open tasks were already handled, using emails that arrived AFTER each task was created.
Mark a task resolved only with clear evidence about the same thing (same payee, product, invoice, period or deliverable):
- a payment receipt, "payment received", "thank you for your payment", a successful charge, a renewal or subscription confirmation;
- an outbound reply from Nitya (or his team, on shared inboxes) that did what was asked;
- the other party confirming it's done, cancelled or no longer needed.
Examples that ARE resolved: a "payment failed", "confirm your payment", "subscription paused" or "invoice due" task from a vendor, followed by that vendor's receipt or "payment successful" for the same plan or amount; a "send X the deck" task followed by Nitya's email attaching it.
A newer reminder, a newer failure, or an invoice for a later period means it is still open. A different period (November vs October) is a different task. If the evidence is only suggestive, leave it open.`;

type Task = { id: string; title: string; details: string | null; created_at: string; reconciled_at?: string | null; source_message_id: string | null; source_thread_id: string | null; source_quote: string | null; origin?: Msg | null };
type Msg = { id: string; thread_id: string; direction: string; from_email: string | null; from_name: string | null; sent_at: string; created_at?: string; snippet: string | null; body_text: string | null };

const domainOf = (e: string | null) => (e?.split("@")[1] ?? "").toLowerCase();

async function laterMessages(task: Task): Promise<Msg[]> {
  const db = adminClient();
  const cols = "id, thread_id, direction, from_email, from_name, sent_at, created_at, snippet, body_text";
  const { data: src } = task.source_message_id ? await db.from("messages").select(cols).eq("id", task.source_message_id).maybeSingle() : { data: null };
  task.origin = src as Msg | null;
  const after = (src as Msg | null)?.sent_at ?? task.created_at;
  const domain = domainOf((src as Msg | null)?.from_email ?? null);

  const ids = new Set<string>();
  try {
    const hits = await searchEverything(`${task.title} ${task.details ?? ""}`.slice(0, 300), { limit: 10 });
    for (const h of hits) if (h.source_table === "messages") ids.add(h.source_id);
  } catch {
    // search is a bonus; sender and thread matches still work
  }
  const queries = [
    ids.size ? db.from("messages").select(cols).in("id", [...ids]).gt("sent_at", after) : null,
    domain && !/^(gmail|googlemail|outlook|hotmail|yahoo|icloud)\./.test(domain) ? db.from("messages").select(cols).ilike("from_email", `%@${domain}`).gt("sent_at", after).order("sent_at").limit(6) : null,
    task.source_thread_id ? db.from("messages").select(cols).eq("thread_id", task.source_thread_id).gt("sent_at", after).order("sent_at").limit(4) : null,
  ].filter(Boolean);
  const results = await Promise.all(queries);
  const seen = new Map<string, Msg>();
  for (const r of results) for (const m of (r!.data ?? []) as Msg[]) if (m.id !== task.source_message_id) seen.set(m.id, m);
  return [...seen.values()].sort((a, b) => a.sent_at.localeCompare(b.sent_at)).slice(0, 8);
}

function render(task: Task, ref: string, msgs: Msg[]) {
  const fmt = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: env.timezone, day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
  return [
    `<task ref="${ref}" from_email_dated="${fmt(task.origin?.sent_at ?? task.created_at)}" sender="${task.origin?.from_email ?? ""}">${task.title}${task.details ? `\n${task.details.slice(0, 500)}` : ""}${task.source_quote ? `\nQuote: "${task.source_quote}"` : ""}</task>`,
    `<later_messages>`,
    ...msgs.map((m) => `<message ${m.direction} from="${m.from_name ?? ""} <${m.from_email ?? ""}>" date="${fmt(m.sent_at)}">${(m.body_text ?? m.snippet ?? "").slice(0, 900)}</message>`),
    `</later_messages>`,
  ].join("\n");
}

/** Checks up to `limit` open email tasks (oldest check first) and closes the ones later mail resolved. */
export async function reconcileOpenTasks(limit = 24, opts: { recheckAll?: boolean } = {}) {
  const db = adminClient();
  let q = db
    .from("tasks")
    .select("id, title, details, created_at, reconciled_at, source_message_id, source_thread_id, source_quote")
    .in("status", ["inbox", "todo", "doing", "waiting"])
    .not("source_thread_id", "is", null)
    .order("reconciled_at", { ascending: true, nullsFirst: true })
    .limit(limit);
  // Normal runs re-check a task every 6 hours; a full re-check skips only what was checked in the last 15 minutes,
  // so repeated calls walk through every open task.
  const stale = new Date(Date.now() - (opts.recheckAll ? 15 * 60_000 : 6 * 3_600_000)).toISOString();
  q = q.or(`reconciled_at.is.null,reconciled_at.lt.${stale}`);
  const { data: tasks } = await q;
  let closed = 0;
  const log: { title: string; candidates: number; verdict: string }[] = [];
  const batch: { task: Task; ref: string; msgs: Msg[] }[] = [];
  for (const t of (tasks ?? []) as Task[]) {
    const msgs = await laterMessages(t);
    // Already judged against this same mail: asking again would give the same answer (audit, 9 Dec).
    // A message counts as new by when Haven stored it, so mail backfilled from a new inbox is seen.
    const since = t.reconciled_at ? new Date(t.reconciled_at).getTime() : 0;
    const hasNew = opts.recheckAll || !since || msgs.some((m) => new Date(m.created_at ?? m.sent_at).getTime() > since);
    if (msgs.length && hasNew) batch.push({ task: t, ref: `T${batch.length + 1}`, msgs });
    else if (msgs.length) {
      log.push({ title: t.title, candidates: msgs.length, verdict: "no new mail since last check" });
      await db.from("tasks").update({ reconciled_at: new Date().toISOString() }).eq("id", t.id);
    } else {
      log.push({ title: t.title, candidates: 0, verdict: "no later mail" });
      await db.from("tasks").update({ reconciled_at: new Date().toISOString() }).eq("id", t.id);
    }
  }
  const chunks: (typeof batch)[] = [];
  for (let i = 0; i < batch.length; i += 6) chunks.push(batch.slice(i, i + 6));
  // A few model calls at a time so a full re-check fits in one job run.
  for (let i = 0; i < chunks.length; i += 4) {
    await Promise.all(chunks.slice(i, i + 4).map(judge));
  }
  async function judge(chunk: typeof batch) {
    const response = await claude("task-closing").beta.messages.parse({
      model: env.claudeModel(),
      max_tokens: 4000,
      ...FALLBACK,
      output_config: { effort: "medium", format: betaZodOutputFormat(VerdictSchema) },
      system: SYSTEM,
      messages: [{ role: "user", content: chunk.map((c) => render(c.task, c.ref, c.msgs)).join("\n\n") }],
    });
    const verdicts = response.parsed_output?.verdicts ?? [];
    if (!response.parsed_output) console.error("reconcile: no parsed output", response.stop_reason, JSON.stringify(response.content).slice(0, 500));
    const now = new Date().toISOString();
    for (const c of chunk) {
      const v = verdicts.find((x) => x.task_ref.replace(/[^a-z0-9]/gi, "").toUpperCase() === c.ref);
      log.push({ title: c.task.title, candidates: c.msgs.length, verdict: !response.parsed_output ? `no output (${response.stop_reason})` : !v ? "no verdict" : v.resolved ? `closed: ${v.evidence}` : "still open" });
      if (v?.resolved) {
        closed++;
        await db
          .from("tasks")
          .update({ status: "done", completed_at: now, closed_by: "martha", closed_reason: v.evidence ?? "A later email shows it's handled", reconciled_at: now })
          .eq("id", c.task.id);
      } else {
        await db.from("tasks").update({ reconciled_at: now }).eq("id", c.task.id);
      }
    }
  }
  console.log("reconcile", JSON.stringify(log));
  return { checked: tasks?.length ?? 0, closed, log };
}
