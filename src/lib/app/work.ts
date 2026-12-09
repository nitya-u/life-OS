import "server-only";
import { adminClient } from "../supabase/admin";
import { horizonOf } from "../life/horizon";
import { REPLY_WINDOW_DAYS } from "../life/replies-rules";

/**
 * The native app's Work tab (Nitya, 9 Dec): Today (on my plate today), To sort, Replies, Team.
 * Open items only, no closed list, no priority chips, no calendar. Same rules as the Tasks page.
 */

const DAY = 86_400_000;
const COLS =
  "id, title, details, status, priority, due_at, owner, source, external_url, source_quote, created_at, horizon, blocked_on, blocking_others, last_update_text, last_update_by, last_update_at, businesses(name), assignee:people!tasks_assignee_id_fkey(name), suggested:people!tasks_suggested_delegate_id_fkey(id, name), threads(subject, source, last_message_at, connected_accounts(external_account_id))";

type Row = {
  id: string;
  title: string;
  details: string | null;
  status: string;
  priority: number;
  due_at: string | null;
  owner: string;
  source: string | null;
  external_url: string | null;
  source_quote: string | null;
  created_at: string;
  horizon: string | null;
  blocked_on: string | null;
  blocking_others: boolean;
  last_update_text: string | null;
  last_update_by: string | null;
  last_update_at: string | null;
  businesses: { name: string } | null;
  assignee: { name: string } | null;
  suggested: { id: string; name: string } | null;
  threads: { subject: string | null; source: string; last_message_at: string | null; connected_accounts: { external_account_id: string } | null } | null;
};

export type AppTask = {
  id: string;
  title: string;
  details: string | null;
  quote: string | null;
  business: string | null;
  source: "ClickUp" | "Email" | "Slack" | "Meeting" | "Haven";
  account: string | null;
  url: string | null;
  dueAt: string | null;
  overdue: boolean;
  createdAt: string;
  withPerson: string | null;
  suggestedId: string | null;
  update: { by: string | null; text: string; at: string | null } | null;
};

function sourceOf(t: Row): AppTask["source"] {
  if (t.source === "clickup") return "ClickUp";
  const s = t.threads?.source;
  if (s === "gmail" || s === "outlook") return "Email";
  if (s === "slack") return "Slack";
  if (s === "meeting") return "Meeting";
  return "Haven";
}

function toApp(t: Row, now: number): AppTask {
  return {
    id: t.id,
    title: t.title,
    details: t.details,
    quote: t.source_quote,
    business: t.businesses?.name ?? null,
    source: sourceOf(t),
    account: t.threads?.connected_accounts?.external_account_id ?? null,
    url: t.external_url,
    dueAt: t.due_at,
    overdue: !!t.due_at && new Date(t.due_at).getTime() < now,
    createdAt: t.created_at,
    withPerson: t.assignee?.name ?? null,
    suggestedId: t.suggested?.id ?? null,
    update: t.last_update_text ? { by: t.last_update_by, text: t.last_update_text.slice(0, 400), at: t.last_update_at } : null,
  };
}

export async function buildWork() {
  const db = adminClient();
  const now = Date.now();
  const [{ data: open }, { data: replies }, { data: people }, { data: sugg }] = await Promise.all([
    db.from("tasks").select(COLS).in("status", ["inbox", "todo", "doing", "waiting"]).order("priority").order("due_at", { ascending: true, nullsFirst: false }).limit(500),
    db.from("threads").select("id, subject, summary, source, last_message_at, businesses(name), connected_accounts(external_account_id)").eq("status", "needs_reply").order("last_message_at", { ascending: false }).limit(60),
    db.from("people").select("id, name").eq("is_team", true).eq("can_delegate_to", true).order("name"),
    db.from("delegation_suggestions").select("id, reason, tasks(id, title), people(id, name)").eq("status", "suggested").order("created_at", { ascending: false }).limit(10),
  ]);
  const rows = (open ?? []) as unknown as Row[];
  const mine = rows.filter((t) => (t.status === "todo" || t.status === "doing") && t.owner === "me");
  const today = mine.filter((t) => horizonOf(t, now).horizon === "today");
  const fresh = (t: Row) => now - new Date(t.threads?.last_message_at ?? t.created_at).getTime() <= REPLY_WINDOW_DAYS * DAY && t.owner !== "someone_else";
  const sort = rows.filter((t) => t.status === "inbox" && fresh(t));
  const team = rows.filter((t) => t.status === "waiting" || (t.status !== "inbox" && t.owner === "delegate"));
  const roster = (people ?? []) as { id: string; name: string }[];
  const rahela = roster.find((p) => /^rahela/i.test(p.name)) ?? null;

  return {
    v: 1,
    generatedAt: new Date(now).toISOString(),
    today: today.map((t) => toApp(t, now)),
    plateCount: mine.length,
    // The rest of the plate, for "Show everything on my plate".
    later: mine.filter((t) => !today.includes(t)).map((t) => toApp(t, now)),
    sort: sort.map((t) => toApp(t, now)),
    replies: (replies ?? []).map((r) => ({
      id: r.id as string,
      subject: (r.subject as string | null) ?? "(no subject)",
      summary: r.summary as string | null,
      source: r.source === "slack" ? "Slack" : "Email",
      account: (r.connected_accounts as unknown as { external_account_id: string } | null)?.external_account_id ?? null,
      business: (r.businesses as unknown as { name: string } | null)?.name ?? null,
      at: r.last_message_at as string | null,
    })),
    team: team.map((t) => toApp(t, now)),
    suggestions: ((sugg ?? []) as unknown as { id: string; reason: string; tasks: { id: string; title: string } | null; people: { id: string; name: string } | null }[])
      .filter((s) => s.tasks && s.people)
      .map((s) => ({ id: s.id, reason: s.reason, taskId: s.tasks!.id, title: s.tasks!.title, personId: s.people!.id, person: s.people!.name })),
    people: roster,
    defaultPersonId: rahela?.id ?? null,
  };
}

