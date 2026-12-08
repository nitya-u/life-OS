import "server-only";
import { adminClient } from "../supabase/admin";
import { env } from "../env";
import { getState, setState } from "../connectors/store";
import { cu, getTask, workspaceMembers } from "./client";

/**
 * Teammates can't open "Nitya's Tasks" (it sits in his personal space), so a task he hands
 * to someone moves to that person's own list, with Nitya kept on as co-assignee.
 *
 * Where those lists live (Nitya's choice, connector_state "clickup.team_mode"):
 *  - "shared" (default): one "Team Tasks" space with a list per person ("Sahil's Tasks"),
 *  - "own": a space per person, like Muba's, holding "<Name>'s Tasks".
 * A list already named "<First>'s Tasks" anywhere in the workspace (Muba's) is reused.
 */
export const TEAM_SPACE_NAME = "Team Tasks";

type Person = { id: string; name: string; clickup_user_id?: string | null; clickup_list_id?: string | null };
type Space = { id: string; name: string };
type List = { id: string; name: string };

export async function workspaceId(): Promise<string> {
  const id = process.env.CLICKUP_TEAM_ID || (await workspaceMembers())[0]?.teamId;
  if (!id) throw new Error("No ClickUp workspace found for this token");
  return id;
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0];
export const personListName = (name: string) => `${firstName(name)}'s Tasks`;

async function spaces(team: string): Promise<Space[]> {
  return (await cu<{ spaces: Space[] }>(`/team/${team}/space`, { query: { archived: false } })).spaces;
}

/** Lists directly in a space plus those in its folders. */
async function listsInSpace(spaceId: string): Promise<List[]> {
  const [{ lists }, { folders }] = await Promise.all([
    cu<{ lists: List[] }>(`/space/${spaceId}/list`, { query: { archived: false } }),
    cu<{ folders: { lists: List[] }[] }>(`/space/${spaceId}/folder`, { query: { archived: false } }),
  ]);
  return [...lists, ...folders.flatMap((f) => f.lists)];
}

async function findOrCreateSpace(team: string, name: string): Promise<Space> {
  const found = (await spaces(team)).find((s) => s.name.toLowerCase() === name.toLowerCase());
  if (found) return found;
  return cu<Space>(`/team/${team}/space`, { method: "POST", body: { name, multiple_assignees: true, features: { due_dates: { enabled: true }, priorities: { enabled: true } } } });
}

/** An existing "<First>'s Tasks" list anywhere in the workspace (e.g. "Muba's Tasks"). */
async function findExistingPersonList(team: string, person: Person): Promise<List | null> {
  const wanted = new Set([personListName(person.name).toLowerCase()]);
  for (const sp of await spaces(team)) {
    if (sp.id === nityaSpaceId()) continue;
    // A space named after the person (Muba) usually holds their list.
    const lists = await listsInSpace(sp.id).catch(() => []);
    const hit = lists.find((l) => wanted.has(l.name.toLowerCase()));
    if (hit) return hit;
  }
  return null;
}

const nityaSpaceId = () => process.env.CLICKUP_NITYA_SPACE_ID || "90161344490";

/** The person's own list id, creating it (and the Team Tasks space) the first time. */
export async function ensurePersonList(person: Person): Promise<string> {
  if (person.clickup_list_id) return person.clickup_list_id;
  const team = await workspaceId();
  let list = await findExistingPersonList(team, person);
  if (!list) {
    const mode = (await getState<{ mode: "shared" | "own" }>("clickup.team_mode"))?.mode ?? "shared";
    const space = await findOrCreateSpace(team, mode === "own" ? firstName(person.name) : TEAM_SPACE_NAME);
    const existing = (await listsInSpace(space.id)).find((l) => l.name.toLowerCase() === personListName(person.name).toLowerCase());
    list = existing ?? (await cu<List>(`/space/${space.id}/list`, { method: "POST", body: { name: personListName(person.name) } }));
  }
  const { space } = await cu<{ space: { id: string } }>(`/list/${list.id}`);
  await ensureSpaceWebhook(space.id).catch((e) => console.error("clickup space webhook", e));
  await adminClient().from("people").update({ clickup_list_id: list.id }).eq("id", person.id);
  return list.id;
}

/**
 * Moves a task into the person's list (ClickUp v3 "home list"), keeping its custom fields,
 * and makes the person + Nitya its assignees. If the task's status doesn't exist in the
 * new list, it is set to the new list's first open status first.
 */
export async function moveTaskToPerson(externalId: string, person: Person, nityaCuId: string | null): Promise<string> {
  const listId = await ensurePersonList(person);
  const task = await getTask(externalId);
  if (task.list.id !== listId) {
    const { statuses } = await cu<{ statuses: { id: string; status: string; type: string }[] }>(`/list/${listId}`);
    const cur = task.status as { id?: string; status: string; type: string };
    const same = statuses.find((x) => x.status.toLowerCase() === cur.status.toLowerCase());
    // The new list may not have the task's status (e.g. "in progress"): map it to the closest one there.
    const dest =
      same ??
      (cur.type === "closed" ? statuses.find((x) => x.type === "closed") : null) ??
      statuses.find((x) => /progress|doing/.test(x.status.toLowerCase())) ??
      statuses.find((x) => x.type === "open") ??
      statuses[0];
    const status_mappings = !same && cur.id && dest ? [{ source_status: cur.id, destination_status: dest.id }] : undefined;
    await cu(`/workspaces/${await workspaceId()}/tasks/${externalId}/home_list/${listId}`, {
      method: "PUT",
      v3: true,
      body: { move_custom_fields: true, ...(status_mappings ? { status_mappings } : {}) },
    });
  }
  const want = [person.clickup_user_id, nityaCuId].filter(Boolean).map(Number);
  const have = new Set(task.assignees.map((a) => a.id));
  const rem = task.assignees.map((a) => a.id).filter((id) => !want.includes(id));
  const add = want.filter((id) => !have.has(id));
  if (add.length || rem.length) await cu(`/task/${externalId}`, { method: "PUT", body: { assignees: { add, rem } } });
  return listId;
}

/** Team lists that Haven follows (each person's list), for the periodic pull. */
export async function teamListIds(): Promise<string[]> {
  const { data } = await adminClient().from("people").select("clickup_list_id").not("clickup_list_id", "is", null);
  return [...new Set((data ?? []).map((p) => p.clickup_list_id as string))].filter((id) => id !== env.clickupTasksListId());
}

const TASK_EVENTS = ["taskUpdated", "taskDeleted", "taskStatusUpdated", "taskAssigneeUpdated", "taskDueDateUpdated", "taskMoved", "taskCommentPosted", "taskCommentUpdated"];

/** One webhook per space that holds team lists, so their updates and comments reach Haven within seconds. */
export async function ensureSpaceWebhook(spaceId: string): Promise<void> {
  const endpoint = `${env.appBaseUrl()}/api/webhooks/clickup`;
  const key = `clickup.webhook.space.${spaceId}`;
  const existing = await getState<{ id: string; secret: string; endpoint: string }>(key);
  if (existing?.endpoint === endpoint) return;
  const res = await cu<{ id: string; webhook: { secret: string } }>(`/team/${await workspaceId()}/webhook`, {
    method: "POST",
    body: { endpoint, events: TASK_EVENTS, space_id: Number(spaceId) },
  });
  if (existing?.id) await cu(`/webhook/${existing.id}`, { method: "DELETE" }).catch(() => undefined);
  const { encryptSecret } = await import("../crypto");
  await setState(key, { id: res.id, secret: encryptSecret(res.webhook.secret), endpoint });
  const all = (await getState<{ ids: string[] }>("clickup.webhook.spaces"))?.ids ?? [];
  if (!all.includes(spaceId)) await setState("clickup.webhook.spaces", { ids: [...all, spaceId] });
}

/** Secrets of the per-space webhooks, for verifying their deliveries. */
export async function spaceWebhookSecrets(): Promise<string[]> {
  const ids = (await getState<{ ids: string[] }>("clickup.webhook.spaces"))?.ids ?? [];
  const { decryptSecret } = await import("../crypto");
  const out: string[] = [];
  for (const id of ids) {
    const s = await getState<{ secret: string }>(`clickup.webhook.space.${id}`);
    if (s) out.push(decryptSecret(s.secret));
  }
  return out;
}
