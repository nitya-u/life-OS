import "server-only";
import { adminClient } from "../supabase/admin";
import { env } from "../env";
import { indexItem } from "../search-index";
import { getState, setState, upsertAccount } from "../connectors/store";
import { cu, fieldText, getTask, listFields, listTasks, workspaceMembers, type CuField, type CuTask } from "./client";
import {
  businessForCompany,
  companyOptionFor,
  msToIso,
  priorityFromClickUp,
  statusFromClickUp,
  statusToClickUp,
  type HavenStatus,
} from "./mapping";

type Ctx = {
  businesses: { id: string; slug: string; name: string }[];
  peopleByCu: Map<string, string>; // clickup user id -> people.id
  meCuId: string | null;
  rahelaCuId: string | null;
  fields: CuField[];
};

async function context(): Promise<Ctx> {
  const db = adminClient();
  const [{ data: businesses }, { data: people }, fields, meCuId] = await Promise.all([
    db.from("businesses").select("id, slug, name"),
    db.from("people").select("id, name, clickup_user_id").not("clickup_user_id", "is", null),
    listFields(env.clickupTasksListId()),
    myClickUpId(),
  ]);
  return {
    businesses: businesses ?? [],
    peopleByCu: new Map((people ?? []).map((p) => [String(p.clickup_user_id), p.id])),
    meCuId,
    rahelaCuId: (people ?? []).find((p) => /^rahela/i.test(String(p.name)))?.clickup_user_id ?? null,
    fields,
  };
}

async function myClickUpId(): Promise<string | null> {
  const cached = await getState<{ id: string }>("clickup.me");
  if (cached) return cached.id;
  const { user } = await cu<{ user: { id: number; email: string; username: string } }>("/user");
  await setState("clickup.me", { id: String(user.id), email: user.email, username: user.username });
  await upsertAccount({ provider: "clickup", external_account_id: user.email, display_name: `ClickUp (${user.username})` });
  return String(user.id);
}

function rowFromTask(t: CuTask, ctx: Ctx) {
  const assignee = t.assignees[0] ? String(t.assignees[0].id) : null;
  const delegated = !!assignee && assignee !== ctx.meCuId;
  const status: HavenStatus = t.archived ? "dropped" : statusFromClickUp(t.status);
  return {
    title: t.name,
    details: t.text_content || t.description || null,
    status,
    priority: priorityFromClickUp(t.priority),
    due_at: msToIso(t.due_date),
    business_id: businessForCompany(fieldText(t, "Company"), ctx.businesses),
    category: fieldText(t, "Category"),
    assignee_clickup_id: assignee,
    assignee_id: assignee ? ctx.peopleByCu.get(assignee) ?? null : null,
    owner: delegated ? "delegate" : "me",
    completed_at: status === "done" ? msToIso(t.date_closed) ?? new Date().toISOString() : null,
    external_id: t.id,
    external_url: t.url,
    clickup_list_id: t.list.id,
    synced_at: new Date().toISOString(),
    sync_error: null,
  };
}

/** Upserts ClickUp tasks into Haven. Returns how many rows changed. */
async function upsertTasks(tasks: CuTask[], ctx: Ctx): Promise<number> {
  const db = adminClient();
  let n = 0;
  for (const t of tasks) {
    const row = rowFromTask(t, ctx);
    const { data: existing } = await db.from("tasks").select("id, assignee_id, owner").eq("external_id", t.id).maybeSingle();
    if (existing) {
      // Handed to a teammate but tracked under Rahela in ClickUp: Haven keeps waiting on the teammate.
      const keepPerson = existing.owner === "delegate" && existing.assignee_id && ctx.rahelaCuId && row.assignee_clickup_id === ctx.rahelaCuId;
      const { error } = await db.from("tasks").update(keepPerson ? { ...row, assignee_id: existing.assignee_id } : row).eq("id", existing.id);
      if (error) throw new Error(`tasks update: ${error.message}`);
    } else {
      const { data, error } = await db
        .from("tasks")
        .insert({ ...row, source: "clickup", created_by: "me", created_at: msToIso(t.date_created) ?? undefined })
        .select("id, created_at")
        .single();
      if (error) throw new Error(`tasks insert: ${error.message}`);
      await indexItem({ source: "tasks", sourceId: data.id, businessId: row.business_id, occurredAt: data.created_at, text: `Task: ${row.title}\n${row.details ?? ""}` });
    }
    n++;
  }
  return n;
}

/** Pulls "Nitya's Tasks" (changes since the last run, or everything the first time). */
export async function pullTasks(): Promise<number> {
  const listId = env.clickupTasksListId();
  const since = await getState<{ at: number }>(`clickup.pull.${listId}`);
  const started = Date.now();
  const tasks = await listTasks(listId, { updatedSince: since ? since.at - 60_000 : undefined });
  const n = tasks.length ? await upsertTasks(tasks, await context()) : 0;
  await setState(`clickup.pull.${listId}`, { at: started });
  return n;
}

/** One task, after a webhook. Deleted tasks become "dropped". */
export async function pullTask(taskId: string, deleted = false): Promise<void> {
  const db = adminClient();
  if (deleted) {
    await db.from("tasks").update({ status: "dropped", synced_at: new Date().toISOString() }).eq("external_id", taskId);
    return;
  }
  const t = await getTask(taskId);
  if (t.list.id !== env.clickupTasksListId()) return;
  await upsertTasks([t], await context());
}

/**
 * Pushes Haven-side changes to ClickUp:
 *  - open tasks Martha created (no external_id yet) are filed in "Nitya's Tasks" with Company + Category,
 *    but only once Nitya has accepted them: "inbox" suggestions stay in Haven until she triages them,
 *  - tasks edited in Haven since their last sync are updated there.
 */
export async function pushTasks(limit = 40): Promise<{ created: number; updated: number; failed: number }> {
  const db = adminClient();
  const ctx = await context();
  const listId = env.clickupTasksListId();
  const company = ctx.fields.find((f) => f.name.toLowerCase() === "company");
  const category = ctx.fields.find((f) => f.name.toLowerCase() === "category");
  const { statuses } = await cu<{ statuses: { status: string }[] }>(`/list/${listId}`);
  const statusNames = statuses.map((s) => s.status);
  const result = { created: 0, updated: 0, failed: 0 };

  const { data: fresh } = await db
    .from("tasks")
    .select("id, title, details, status, priority, due_at, business_id, category, assignee_id, owner, source_thread_id, source_quote, people:assignee_id(clickup_user_id), businesses(slug, name), threads:source_thread_id(subject, source)")
    .is("external_id", null)
    .in("owner", ["me", "delegate"])
    .not("status", "in", "(inbox,done,dropped)")
    .order("created_at", { ascending: true })
    .limit(limit);

  // Category (Strategic / Operational / Growth) from the nature of the task, so Martha's tasks arrive filed like Nitya's own.
  const uncategorised = (fresh ?? []).filter((t) => !t.category);
  if (uncategorised.length) {
    const { classifyCategories } = await import("./category");
    const cats = await classifyCategories(uncategorised);
    for (const t of uncategorised) {
      const c = cats.get(t.id);
      if (!c) continue;
      t.category = c;
      await db.from("tasks").update({ category: c }).eq("id", t.id);
    }
  }

  for (const t of fresh ?? []) {
    try {
      const biz = (t.businesses as unknown as { slug: string; name: string } | null) ?? null;
      // Everything Nitya hands off is tracked in his list under Rahela (Nitya, 8 Dec); the teammate hears on Slack.
      const assignee = t.owner === "delegate" ? (ctx.rahelaCuId ?? null) : (t.people as unknown as { clickup_user_id: string | null } | null)?.clickup_user_id;
      const thread = t.threads as unknown as { subject: string | null; source: string } | null;
      const custom_fields: { id: string; value: unknown }[] = [];
      const companyOpt = company ? companyOptionFor(biz, company.type_config?.options ?? []) : null;
      if (company && companyOpt) custom_fields.push({ id: company.id, value: companyOpt });
      const catOpt = category?.type_config?.options?.find((o) => o.name?.toLowerCase() === (t.category ?? "").toLowerCase());
      if (category && catOpt) custom_fields.push({ id: category.id, value: catOpt.id });
      // No Haven link: the team can't open Haven, so the origin is written out instead.
      const origin = thread ? `\n\nFrom ${thread.source === "meeting" ? "meeting" : thread.source}: ${thread.subject ?? "(no subject)"}${t.source_quote ? `\n> ${t.source_quote}` : ""}` : "";
      const created = await cu<CuTask>(`/list/${listId}/task`, {
        method: "POST",
        body: {
          name: t.title,
          description: `${t.details ?? ""}${origin}\n\n(Added by Martha)`.trim(),
          status: statusToClickUp(t.status as HavenStatus, statusNames),
          priority: t.priority,
          due_date: t.due_at ? new Date(t.due_at).getTime() : undefined,
          due_date_time: false,
          assignees: [assignee ?? ctx.meCuId].filter(Boolean).map(Number),
          custom_fields,
        },
      });
      await db
        .from("tasks")
        .update({ external_id: created.id, external_url: created.url, clickup_list_id: listId, synced_at: new Date().toISOString(), sync_error: null })
        .eq("id", t.id);
      result.created++;
    } catch (e) {
      result.failed++;
      await db.from("tasks").update({ sync_error: String(e).slice(0, 500) }).eq("id", t.id);
    }
  }

  // Edits made in Haven after the last sync (2 s of slack for the touch trigger). The comparison runs in
  // the database (tasks_pending_push), not on an arbitrary page of rows: with ~1,500 ClickUp tasks a plain
  // .limit(200) missed most edits, so closes made in Haven sometimes never reached ClickUp.
  const { data: edited, error: editedErr } = await db.rpc("tasks_pending_push", { max_rows: 100 });
  if (editedErr) throw new Error(`tasks_pending_push: ${editedErr.message}`);
  for (const t of (edited ?? []) as PushRow[]) {
    if (await pushEdit(t, statusNames)) result.updated++;
    else result.failed++;
  }
  return result;
}

type PushRow = { id: string; external_id: string; title: string; status: string; priority: number; due_at: string | null };

/** Sends one task's Haven state (name, status, priority, due) to ClickUp. True when ClickUp took it. */
async function pushEdit(t: PushRow, statusNames: string[]): Promise<boolean> {
  const db = adminClient();
  try {
    await cu(`/task/${t.external_id}`, {
      method: "PUT",
      body: {
        name: t.title,
        status: statusToClickUp(t.status as HavenStatus, statusNames),
        priority: t.priority,
        due_date: t.due_at ? new Date(t.due_at).getTime() : null,
        archived: t.status === "dropped" ? true : undefined,
      },
    });
    await db.from("tasks").update({ synced_at: new Date().toISOString(), sync_error: null }).eq("id", t.id);
    return true;
  } catch (e) {
    await db.from("tasks").update({ sync_error: String(e).slice(0, 500), synced_at: new Date().toISOString() }).eq("id", t.id);
    return false;
  }
}

/**
 * Right after Nitya closes, reopens or edits a ClickUp task in Haven: send it now instead of
 * waiting for the 10-minute job. Never throws; the job retries anything that didn't go through.
 */
export async function pushTaskNow(taskId: string): Promise<void> {
  if (!env.clickupToken()) return;
  try {
    const { data: t } = await adminClient().from("tasks").select("id, external_id, title, status, priority, due_at, clickup_list_id").eq("id", taskId).maybeSingle();
    if (!t?.external_id) return;
    const listId = (t.clickup_list_id as string | null) ?? env.clickupTasksListId();
    const { statuses } = await cu<{ statuses: { status: string }[] }>(`/list/${listId}`);
    await pushEdit(t as PushRow, statuses.map((s) => s.status));
  } catch (e) {
    console.error("pushTaskNow", taskId, e);
  }
}

/** Assigns a task in ClickUp (delegation) and mirrors it locally. */
export async function assignTask(taskId: string, clickupUserId: string): Promise<void> {
  const db = adminClient();
  const { data: t } = await db.from("tasks").select("external_id, assignee_clickup_id").eq("id", taskId).single();
  if (!t?.external_id) throw new Error("Task isn't in ClickUp yet; it will be filed on the next sync.");
  await cu(`/task/${t.external_id}`, {
    method: "PUT",
    body: { assignees: { add: [Number(clickupUserId)], rem: t.assignee_clickup_id && t.assignee_clickup_id !== clickupUserId ? [Number(t.assignee_clickup_id)] : [] } },
  });
  await pullTask(t.external_id);
}

/**
 * Someone commented on a task in Nitya's list: keep the newest comment that isn't his on the task,
 * so a delegate's report-back shows in Haven, and tell him when it's on a task he handed off.
 */
export async function pullLatestComment(clickupTaskId: string): Promise<void> {
  const db = adminClient();
  const { data: task } = await db.from("tasks").select("id, title, owner, last_update_at").eq("external_id", clickupTaskId).maybeSingle();
  if (!task) return;
  const me = await myClickUpId();
  const { comments } = await cu<{ comments: { comment_text: string; date: string; user: { id: number; username: string } }[] }>(`/task/${clickupTaskId}/comment`);
  const latest = comments
    .filter((c) => String(c.user.id) !== me && c.comment_text?.trim())
    .sort((a, b) => Number(b.date) - Number(a.date))[0];
  if (!latest) return;
  const at = msToIso(latest.date)!;
  if (task.last_update_at && new Date(task.last_update_at).getTime() >= new Date(at).getTime()) return;
  await db.from("tasks").update({ last_update_text: latest.comment_text.trim().slice(0, 2000), last_update_by: latest.user.username, last_update_at: at }).eq("id", task.id);
  if (task.owner === "delegate") {
    const { notifyNitya } = await import("../notify");
    await notifyNitya({ title: `${latest.user.username} on "${task.title}"`, body: latest.comment_text.trim().slice(0, 300), url: "/tasks?tab=team", tag: `task-${task.id}`, category: "team", data: { task_id: task.id } }).catch(() => undefined);
  }
}

/**
 * Fills the task's "Note" text column in Nitya's list (he adds it himself), e.g.
 * "Delegated to Sahil on 8 Dec: …". Does nothing until the column exists.
 */
export async function setTaskNote(clickupTaskId: string, note: string): Promise<boolean> {
  const field = (await listFields(env.clickupTasksListId())).find((f) => /^notes?$/i.test(f.name.trim()) && /text/.test(f.type));
  if (!field) return false;
  await cu(`/task/${clickupTaskId}/field/${field.id}`, { method: "POST", body: { value: note.slice(0, 2000) } });
  return true;
}

export async function commentOnTask(clickupTaskId: string, text: string): Promise<void> {
  await cu(`/task/${clickupTaskId}/comment`, { method: "POST", body: { comment_text: text, notify_all: true } });
}

/**
 * People from ClickUp: the Team Directory (team) and Clients lists in the Management space.
 * Reads only names, emails, titles and departments; never salary, emergency contacts or HR notes.
 */
export async function syncPeople(): Promise<{ team: number; clients: number }> {
  const db = adminClient();
  const members = (await workspaceMembers()).flatMap((w) => w.members);
  const byEmail = new Map(members.filter((m) => m.email).map((m) => [m.email!.toLowerCase(), m]));
  const { data: sherpa } = await db.from("businesses").select("id").eq("slug", "social-sherpa").maybeSingle();

  const upsertPerson = async (row: Record<string, unknown> & { clickup_task_id: string }) => {
    const { data: existing } = await db.from("people").select("id").eq("clickup_task_id", row.clickup_task_id).maybeSingle();
    if (existing) await db.from("people").update(row).eq("id", existing.id);
    else {
      // Re-link a person Martha already knew by email or ClickUp id.
      const email = (row.emails as string[])[0];
      const { data: known } = email
        ? await db.from("people").select("id").contains("emails", [email]).is("clickup_task_id", null).maybeSingle()
        : { data: null };
      if (known) await db.from("people").update(row).eq("id", known.id);
      else await db.from("people").insert(row);
    }
  };

  let team = 0;
  for (const t of await listTasks(env.clickupTeamDirectoryListId(), { includeClosed: false })) {
    const email = fieldText(t, "Email")?.toLowerCase() ?? null;
    const member = (email && byEmail.get(email)) || t.assignees[0] || null;
    const title = fieldText(t, "Title");
    const dept = fieldText(t, "Department");
    const cuId = member ? String(member.id) : null;
    const clash = cuId ? (await db.from("people").select("clickup_task_id").eq("clickup_user_id", cuId).maybeSingle()).data : null;
    await upsertPerson({
      name: t.name.trim(),
      emails: [email, member?.email?.toLowerCase()].filter((x, i, a): x is string => !!x && a.indexOf(x) === i),
      clickup_user_id: clash && clash.clickup_task_id !== t.id ? null : cuId,
      clickup_task_id: t.id,
      role: [title, dept].filter(Boolean).join(" · ") || null,
      strengths: fieldText(t, "Skills"),
      business_id: sherpa?.id ?? null,
      is_team: true,
      can_delegate_to: !!cuId,
      source: "clickup",
    });
    team++;
  }

  let clients = 0;
  for (const t of await listTasks(env.clickupClientsListId(), { includeClosed: false })) {
    const email = fieldText(t, "Client Email")?.toLowerCase() ?? null;
    await upsertPerson({
      name: t.name.trim(),
      emails: email ? [email] : [],
      clickup_task_id: t.id,
      role: `Client${fieldText(t, "Services") ? ` (${fieldText(t, "Services")})` : ""}`,
      business_id: sherpa?.id ?? null,
      is_team: false,
      can_delegate_to: false,
      source: "clickup",
    });
    clients++;
  }
  return { team, clients };
}

const TASK_EVENTS = [
  "taskCreated", "taskUpdated", "taskDeleted", "taskPriorityUpdated", "taskStatusUpdated",
  "taskAssigneeUpdated", "taskDueDateUpdated", "taskTagUpdated", "taskMoved", "taskCommentPosted", "taskCommentUpdated",
];

/** Registers (once) a webhook on "Nitya's Tasks". Secrets are kept encrypted in connector_state via setState. */
export async function ensureWebhooks(): Promise<{ created: boolean }> {
  const endpoint = `${env.appBaseUrl()}/api/webhooks/clickup`;
  const existing = await getState<{ id: string; secret: string; endpoint: string }>("clickup.webhook");
  if (existing?.endpoint === endpoint) return { created: false };
  const teams = await workspaceMembers();
  const teamId = process.env.CLICKUP_TEAM_ID || teams[0]?.teamId;
  if (!teamId) throw new Error("No ClickUp workspace found for this token");
  const res = await cu<{ id: string; webhook: { secret: string } }>(`/team/${teamId}/webhook`, {
    method: "POST",
    body: { endpoint, events: TASK_EVENTS, list_id: Number(env.clickupTasksListId()) },
  });
  if (existing?.id) await cu(`/webhook/${existing.id}`, { method: "DELETE" }).catch(() => undefined);
  const { encryptSecret } = await import("../crypto");
  await setState("clickup.webhook", { id: res.id, secret: encryptSecret(res.webhook.secret), endpoint });
  return { created: true };
}

export async function webhookSecret(): Promise<string | null> {
  const s = await getState<{ secret: string }>("clickup.webhook");
  if (!s) return null;
  const { decryptSecret } = await import("../crypto");
  return decryptSecret(s.secret);
}

/**
 * Tasks Martha filed earlier without a Category (or with a Haven link in the description, which the
 * team can't open): fill the Category and clean the description. A small batch per run.
 */
export async function fillMarthaTaskFields(limit = 25): Promise<{ categorised: number; cleaned: number }> {
  const db = adminClient();
  const { data: rows } = await db
    .from("tasks")
    .select("id, title, details, external_id")
    .neq("source", "clickup")
    .not("external_id", "is", null)
    .is("category", null)
    .not("status", "in", "(done,dropped)")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (!rows?.length) return { categorised: 0, cleaned: 0 };
  const field = (await listFields(env.clickupTasksListId())).find((f) => f.name.toLowerCase() === "category");
  const { classifyCategories } = await import("./category");
  const { stripHavenLinks } = await import("../life/handoff-text");
  const cats = await classifyCategories(rows);
  let categorised = 0;
  let cleaned = 0;
  for (const r of rows) {
    const c = cats.get(r.id);
    if (!c) continue;
    try {
      const opt = field?.type_config?.options?.find((o) => o.name?.toLowerCase() === c.toLowerCase());
      if (field && opt) await cu(`/task/${r.external_id}/field/${field.id}`, { method: "POST", body: { value: opt.id } });
      const t = await cu<{ description?: string | null; text_content?: string | null }>(`/task/${r.external_id}`);
      const text = t.text_content ?? t.description ?? "";
      if (/nityaumat\.com/i.test(text)) {
        await cu(`/task/${r.external_id}`, { method: "PUT", body: { description: stripHavenLinks(text) } });
        cleaned++;
      }
      await db.from("tasks").update({ category: c, synced_at: new Date().toISOString() }).eq("id", r.id);
      categorised++;
    } catch (e) {
      console.error("fillMarthaTaskFields", r.id, e);
    }
  }
  return { categorised, cleaned };
}

/** Everything the 5-minute job does for ClickUp. */
export async function runClickUp(): Promise<Record<string, unknown>> {
  if (!env.clickupToken()) return { skipped: "not connected" };
  const out: Record<string, unknown> = {};
  out.webhook = await ensureWebhooks().catch((e) => `error: ${e}`);
  out.pulled = await pullTasks();
  out.pushed = await pushTasks();
  out.fields = await fillMarthaTaskFields().catch((e) => `error: ${e}`);
  const lastPeople = await getState<{ at: number }>("clickup.people");
  if (!lastPeople || Date.now() - lastPeople.at > 6 * 3600_000) {
    out.people = await syncPeople();
    await setState("clickup.people", { at: Date.now() });
  }
  return out;
}
