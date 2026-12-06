import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import { assignTask } from "@/lib/clickup/sync";

/**
 * Hands a task to a team member: marks it waiting on them in Haven and, when the task
 * lives in ClickUp and the person has a ClickUp account, assigns it there too.
 * Returns a short note on what happened in ClickUp (empty when nothing to say).
 */
export async function delegateTaskTo(taskId: string, personId: string): Promise<string> {
  const db = adminClient();
  const [{ data: task }, { data: person }] = await Promise.all([
    db.from("tasks").select("*").eq("id", taskId).single(), // "*" so this works before the ClickUp columns exist
    db.from("people").select("*").eq("id", personId).single(),
  ]);
  if (!task || !person) throw new Error("Task or person not found");
  await db.from("tasks").update({ owner: "delegate", status: "waiting", assignee_id: person.id, waiting_since: new Date().toISOString() }).eq("id", task.id);
  await db.from("delegation_suggestions").update({ status: "accepted", decided_at: new Date().toISOString() }).eq("task_id", task.id).eq("status", "suggested");
  if (!task.external_id || !person.clickup_user_id) return "";
  try {
    await assignTask(task.id, person.clickup_user_id);
    return " Assigned in ClickUp too.";
  } catch (e) {
    return ` (ClickUp didn't take it: ${(e as Error).message})`;
  }
}
