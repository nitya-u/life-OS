import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import { assignTask, commentOnTask } from "@/lib/clickup/sync";
import { postAsNitya } from "@/lib/slack/slack";

type Person = { id: string; name: string; clickup_user_id?: string | null; slack_user_id?: string | null };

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
  if (task.external_id) {
    try {
      if (person.clickup_user_id) await assignTask(task.id, person.clickup_user_id);
      if (brief) await commentOnTask(task.external_id, `${brief}\n(Please report back to Nitya when done.)`);
      if (person.clickup_user_id) out += " Assigned in ClickUp too.";
    } catch (e) {
      out += ` (ClickUp didn't take it: ${(e as Error).message})`;
    }
  }
  // Nitya pressed "send" on this brief, so it goes to them on Slack from him as well (Slack is where Rahela looks first).
  if (person.slack_user_id) {
    const first = person.name.split(" ")[0];
    const link = task.external_url ? `\nClickUp: ${task.external_url}` : "";
    const text = `Hi ${first}, can you take this on: *${task.title}*${brief ? `\n${brief}` : ""}${link}\nPlease update me when it's done.`;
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
