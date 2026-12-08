import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import { commentOnTask, myClickUpId, pullTask } from "@/lib/clickup/sync";
import { cu } from "@/lib/clickup/client";
import { moveTaskToPerson } from "@/lib/clickup/team";
import { postAsNitya } from "@/lib/slack/slack";
import { contextLines, handoffComment, handoffSlack, stripHavenLinks, type HandoffInput } from "./handoff-text";

type Person = { id: string; name: string; clickup_user_id?: string | null; clickup_list_id?: string | null; slack_user_id?: string | null };

type TaskRow = {
  id: string;
  title: string;
  details: string | null;
  due_at: string | null;
  source_quote: string | null;
  source_thread_id: string | null;
  external_id: string | null;
  external_url: string | null;
};

/** Everything a teammate needs, read from the task and the conversation it came from. */
async function handoffInput(task: TaskRow, brief: string | null): Promise<HandoffInput> {
  const db = adminClient();
  let source: HandoffInput["source"] = null;
  if (task.source_thread_id) {
    const [{ data: thread }, { data: msgs }] = await Promise.all([
      db.from("threads").select("source, subject").eq("id", task.source_thread_id).maybeSingle(),
      db
        .from("messages")
        .select("direction, from_name, from_email, to_emails, cc_emails, sent_at, body_text, snippet")
        .eq("thread_id", task.source_thread_id)
        .order("sent_at", { ascending: false })
        .limit(10),
    ]);
    const lastIn = (msgs ?? []).find((m) => m.direction === "inbound") ?? msgs?.[0];
    if (thread) {
      const people = new Set<string>();
      for (const m of msgs ?? []) for (const e of [m.from_email, ...((m.to_emails as string[]) ?? []), ...((m.cc_emails as string[]) ?? [])]) if (e) people.add(e.toLowerCase());
      if (lastIn?.from_email) people.delete(lastIn.from_email.toLowerCase());
      const { data: accts } = await db.from("connected_accounts").select("external_account_id");
      for (const a of accts ?? []) people.delete(String(a.external_account_id).toLowerCase());
      source = {
        kind: thread.source,
        subject: thread.subject,
        fromName: lastIn?.from_name ?? null,
        fromEmail: lastIn?.from_email ?? null,
        at: lastIn?.sent_at ?? null,
        excerpt: lastIn?.body_text ?? lastIn?.snippet ?? null,
        others: [...people].slice(0, 6),
      };
    }
  }
  return { title: task.title, details: task.details, brief, due: task.due_at, quote: task.source_quote, source, clickupUrl: task.external_url };
}

/** Replaces Haven links in the ClickUp description with the written-out context. */
async function rewriteDescription(externalId: string, h: HandoffInput): Promise<void> {
  const t = await cu<{ description?: string | null; text_content?: string | null }>(`/task/${externalId}`);
  const current = t.text_content ?? t.description ?? "";
  const cleaned = stripHavenLinks(current);
  const hasContext = /Where it came from:/.test(cleaned);
  const next = hasContext ? cleaned : [cleaned, contextLines({ ...h, details: cleaned.includes((h.details ?? "").slice(0, 40)) ? null : h.details }).join("\n")].filter(Boolean).join("\n\n");
  if (next.trim() !== current.trim()) await cu(`/task/${externalId}`, { method: "PUT", body: { description: next } });
}

/** Nitya's EA. Every task from Nitya's ClickUp list goes through her (Nitya, 7 Dec). */
export async function findRahela(): Promise<Person | null> {
  // There can be more than one "Rahela" (a manual entry and the ClickUp Team Directory one):
  // prefer the one ClickUp knows, or assigning the task there silently does nothing.
  const { data } = await adminClient().from("people").select("*").ilike("name", "rahela%").order("clickup_user_id", { ascending: true, nullsFirst: false }).limit(1).maybeSingle();
  return (data as Person | null) ?? null;
}

/**
 * Hands a task to a team member: marks it waiting on them in Haven and, when the task
 * lives in ClickUp, assigns it there too.
 * Tasks from Nitya's ClickUp list only ever go to Rahela, with a brief: she hands them on
 * to the right person and reports back. Asking for anyone else routes it to her, naming them.
 * Returns a short note on what happened (empty when nothing to say).
 */
export async function delegateTaskTo(taskId: string, personId: string, brief?: string | null): Promise<string> {
  const db = adminClient();
  const [{ data: task }, { data: wanted }] = await Promise.all([
    db.from("tasks").select("*").eq("id", taskId).single(), // "*" so this works before the ClickUp columns exist
    db.from("people").select("*").eq("id", personId).single(),
  ]);
  if (!task || !wanted) throw new Error("Task or person not found");

  let person = wanted as Person;
  let note = "";
  const viaRahela = task.source === "clickup";
  if (viaRahela) {
    const rahela = await findRahela();
    if (!rahela) throw new Error("Tasks from Nitya's Tasks go to Rahela, but she isn't in the team list yet.");
    if (rahela.id !== person.id) note = ` Sent to Rahela to pass to ${person.name}.`;
    const forWho = rahela.id === person.id ? "" : `Please get ${person.name} on this. `;
    brief = `${forWho}${brief?.trim() || ""}`.trim() || null;
    person = rahela;
  }

  await db
    .from("tasks")
    .update({
      owner: "delegate",
      status: "waiting",
      assignee_id: person.id,
      waiting_since: new Date().toISOString(),
      ...(brief ? { details: [task.details, `Brief for ${person.name}: ${brief}`].filter(Boolean).join("\n") } : {}),
    })
    .eq("id", task.id);
  await db.from("delegation_suggestions").update({ status: "accepted", decided_at: new Date().toISOString() }).eq("task_id", task.id).eq("status", "suggested");
  let out = note;
  const h = await handoffInput(task as TaskRow, brief ?? null);
  if (task.external_id) {
    try {
      // Teammates can't open "Nitya's Tasks", so the task moves to their own list, Nitya staying on as co-assignee.
      if (person.clickup_user_id) {
        const listId = await moveTaskToPerson(task.external_id, person, await myClickUpId());
        await db.from("tasks").update({ clickup_list_id: listId }).eq("id", task.id);
        out += ` Moved to ${person.name.split(" ")[0]}'s list in ClickUp, with you on it too.`;
      }
      await rewriteDescription(task.external_id, h).catch((e) => console.error("handoff description", e));
      await commentOnTask(task.external_id, handoffComment(h));
      await pullTask(task.external_id).catch(() => undefined);
    } catch (e) {
      out += ` (ClickUp didn't take it: ${(e as Error).message})`;
    }
  }
  // Nitya pressed "send" on this brief, so it goes to them on Slack from him as well, with the whole context (no Haven links).
  if (person.slack_user_id) {
    const first = person.name.split(" ")[0];
    const text = handoffSlack(h, first);
    try {
      await postAsNitya(person.slack_user_id, text);
      out += " Sent on Slack.";
    } catch (e) {
      out += ` (Slack didn't send: ${(e as Error).message})`;
    }
  }
  return out;
}

/** How Nitya clears a task that shouldn't be on his list, teaching Martha when he says why. */
export type DismissKind = "delete" | "not_mine" | "not_task" | "closed";

export async function dismissTask(taskId: string, kind: DismissKind, why?: string | null): Promise<void> {
  const db = adminClient();
  const { data: task } = await db.from("tasks").select("id, title").eq("id", taskId).single();
  if (!task) return;
  const reason = why?.trim() || null;
  const label = { delete: "Deleted", not_mine: "Not my task", not_task: "Not a task", closed: "Closed long ago" }[kind];
  const now = new Date().toISOString();
  await db
    .from("tasks")
    .update({
      status: kind === "closed" ? "done" : "dropped",
      ...(kind === "not_mine" ? { owner: "someone_else" } : {}),
      ...(kind === "closed" ? { completed_at: now } : {}),
      closed_by: "me",
      closed_reason: reason ? `${label}: ${reason}` : label,
    })
    .eq("id", task.id);
  await db.from("delegation_suggestions").update({ status: "dismissed", decided_at: now }).eq("task_id", task.id).eq("status", "suggested");
  if (kind === "delete" && !reason) return;
  const lesson = {
    delete: `Nitya deleted "${task.title}"`,
    not_mine: `Not Nitya's task: "${task.title}"`,
    not_task: `Not a real task: "${task.title}"`,
    closed: `Already handled before Haven saw it: "${task.title}"`,
  }[kind];
  await db.from("martha_notes").insert({ kind: "preference", body: reason ? `${lesson}. Why: ${reason}` : lesson, example: task.title, source: "taught", confidence: 0.9 });
}
