import "server-only";
import { env } from "../env";
import { fetchWithRetry } from "../connectors/store";

const BASE = "https://api.clickup.com/api/v2";
const BASE_V3 = "https://api.clickup.com/api/v3";

export class ClickUpNotConfigured extends Error {
  constructor() {
    super("ClickUp isn't connected yet (CLICKUP_API_TOKEN missing)");
  }
}

/** Calls the ClickUp API as Nitya (personal token). Retries on 429 (100 requests/minute on most plans). */
export async function cu<T = unknown>(
  path: string,
  init: { method?: string; body?: unknown; query?: Record<string, string | number | boolean | undefined>; v3?: boolean } = {},
): Promise<T> {
  const token = env.clickupToken();
  if (!token) throw new ClickUpNotConfigured();
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(init.query ?? {})) if (v !== undefined) qs.set(k, String(v));
  const url = `${init.v3 ? BASE_V3 : BASE}${path}${qs.size ? `?${qs}` : ""}`;
  const res = await fetchWithRetry(url, {
    method: init.method ?? "GET",
    headers: { Authorization: token, "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`ClickUp ${init.method ?? "GET"} ${path} → ${res.status}: ${text.slice(0, 300)}`);
  return (text ? JSON.parse(text) : {}) as T;
}

export type CuUser = { id: number; username: string; email?: string | null };
export type CuField = {
  id: string;
  name: string;
  type: string;
  value?: unknown;
  type_config?: { options?: { id: string; name?: string; label?: string; orderindex: number }[] };
};
export type CuTask = {
  id: string;
  name: string;
  description?: string | null;
  text_content?: string | null;
  status: { status: string; type: string };
  priority: { id: string; priority: string } | null;
  assignees: CuUser[];
  due_date: string | null;
  date_created: string;
  date_updated: string;
  date_closed: string | null;
  url: string;
  list: { id: string };
  parent?: string | null;
  archived?: boolean;
  custom_fields?: CuField[];
};

export async function listTasks(listId: string, opts: { updatedSince?: number; includeClosed?: boolean } = {}): Promise<CuTask[]> {
  const out: CuTask[] = [];
  for (let page = 0; page < 50; page++) {
    const res = await cu<{ tasks: CuTask[]; last_page?: boolean }>(`/list/${listId}/task`, {
      query: {
        page,
        include_closed: opts.includeClosed ?? true,
        subtasks: true,
        date_updated_gt: opts.updatedSince,
      },
    });
    out.push(...res.tasks);
    if (res.last_page !== false && res.tasks.length < 100) break;
  }
  return out;
}

export const getTask = (id: string) => cu<CuTask>(`/task/${id}`);
export const listFields = (listId: string) => cu<{ fields: CuField[] }>(`/list/${listId}/field`).then((r) => r.fields);

/** All workspace members (id, name, email), for matching people across ClickUp, Slack and email. */
export async function workspaceMembers(): Promise<{ teamId: string; members: CuUser[] }[]> {
  const res = await cu<{ teams: { id: string; members: { user: CuUser }[] }[] }>("/team");
  return res.teams.map((t) => ({ teamId: t.id, members: t.members.map((m) => m.user) }));
}

/** Reads a custom field's value as display text (dropdown option name, label names, email...). */
export function fieldText(task: CuTask, name: string): string | null {
  const f = task.custom_fields?.find((x) => x.name.toLowerCase() === name.toLowerCase());
  if (!f || f.value === undefined || f.value === null || f.value === "") return null;
  const opts = f.type_config?.options ?? [];
  if (f.type === "drop_down") {
    const v = f.value;
    const o = opts.find((x) => x.id === v || x.orderindex === Number(v));
    return o?.name ?? null;
  }
  if (f.type === "labels" && Array.isArray(f.value)) {
    return (f.value as string[]).map((id) => opts.find((o) => o.id === id)?.label ?? "").filter(Boolean).join(", ") || null;
  }
  if (typeof f.value === "string" || typeof f.value === "number") return String(f.value);
  return null;
}
