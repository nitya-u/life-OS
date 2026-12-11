import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Answers one of Aishu's requests. "On it" on a task request also puts it on Nitya's list (family lane). */
export async function answerPartnerRequest(d: SupabaseClient, id: string, status: "accepted" | "done" | "declined", response: string | null) {
  const { data: req } = await d.from("partner_requests").select("body, kind, task_id, due_on").eq("id", id).single();
  let taskId = req?.task_id ?? null;
  if (status === "accepted" && req && !taskId && req.kind === "task") {
    const { data: t } = await d
      .from("tasks")
      .insert({ title: req.body.slice(0, 120), details: "Asked by your wife in Haven", lane: "family", status: "todo", requested_by_partner: true, due_at: req.due_on ? new Date(`${req.due_on}T18:00:00+05:30`).toISOString() : null, created_by: "me" })
      .select("id")
      .single();
    taskId = t?.id ?? null;
  }
  await d.from("partner_requests").update({ status, response, task_id: taskId }).eq("id", id);
}
