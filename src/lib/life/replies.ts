import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import { getSecret } from "@/lib/connectors/store";
import { slackApi, teamState } from "@/lib/slack/slack";
import { replySettlement, type OwedThread, type Msg } from "./replies-rules";

/**
 * "Waiting on your reply" used to trust each thread on its own, so it missed replies Nitya sent
 * from another account, in a new email to the same person, in Slack outside the thread, or
 * by other means (WhatsApp, a call) that he then marked done on the task.
 * This pass looks at every thread still marked as owing a reply and settles the ones that are
 * answered, writing down why so the Tasks page can say so and Nitya can undo it.
 * Runs after every mail sync (5 minutes) and when the Tasks page asks for a refresh.
 */
export async function settleOwedReplies(): Promise<{ checked: number; settled: Record<string, number> }> {
  const db = adminClient();
  const { data: owed } = await db
    .from("threads")
    .select("id, source, account_id, external_id, subject, last_message_at")
    .eq("status", "needs_reply")
    .order("last_message_at", { ascending: false })
    .limit(200);
  if (!owed?.length) return { checked: 0, settled: {} };
  const ids = owed.map((t) => t.id);

  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const [{ data: msgs }, { data: tasks }, { data: accounts }, { data: businesses }, { data: outbound }] = await Promise.all([
    db.from("messages").select("thread_id, direction, from_email, to_emails, cc_emails, sent_at").in("thread_id", ids).order("sent_at"),
    db.from("tasks").select("source_thread_id, status, closed_by").in("source_thread_id", ids),
    db.from("connected_accounts").select("external_account_id, send_as, provider").in("provider", ["google", "microsoft"]),
    db.from("businesses").select("domains"),
    // Everything Nitya sent lately, from any account (email only; Slack is checked live below).
    db.from("messages").select("thread_id, direction, from_email, to_emails, cc_emails, sent_at, threads!inner(subject, source)").eq("direction", "outbound").gte("sent_at", since).in("threads.source", ["gmail", "outlook"]).order("sent_at", { ascending: false }).limit(1000),
  ]);

  const mine = new Set<string>();
  for (const a of accounts ?? []) {
    if (a.external_account_id?.includes("@")) mine.add(a.external_account_id.toLowerCase());
    for (const s of (a.send_as as string[] | null) ?? []) mine.add(s.toLowerCase());
  }
  const ownDomains = new Set((businesses ?? []).flatMap((b) => ((b.domains as string[] | null) ?? []).map((d) => d.toLowerCase())));
  const sent = ((outbound ?? []) as unknown as (Msg & { threads: { subject: string | null } })[]).map((m) => ({ ...m, subject: m.threads?.subject ?? null }));

  const byThread = new Map<string, Msg[]>();
  for (const m of (msgs ?? []) as Msg[]) byThread.set(m.thread_id, [...(byThread.get(m.thread_id) ?? []), m]);
  const tasksByThread = new Map<string, { status: string; closed_by: string | null }[]>();
  for (const t of tasks ?? []) if (t.source_thread_id) tasksByThread.set(t.source_thread_id, [...(tasksByThread.get(t.source_thread_id) ?? []), t]);

  const settled: Record<string, number> = {};
  const now = new Date().toISOString();
  for (const t of owed as OwedThread[]) {
    let verdict = replySettlement(t, byThread.get(t.id) ?? [], tasksByThread.get(t.id) ?? [], sent, { mine, ownDomains, now: Date.now() });
    if (!verdict && t.source === "slack") verdict = await slackAnswered(t, byThread.get(t.id) ?? []).catch(() => null);
    if (!verdict) continue;
    // Only flip it if nothing new arrived meanwhile (the 5-minute sync may be running).
    await db
      .from("threads")
      .update({ status: verdict.status, reply_settled_at: now, reply_settled_reason: verdict.reason })
      .eq("id", t.id)
      .eq("status", "needs_reply")
      .eq("last_message_at", t.last_message_at);
    settled[verdict.kind] = (settled[verdict.kind] ?? 0) + 1;
  }
  return { checked: owed.length, settled };
}

/**
 * Slack: did Nitya answer after the ask, in the thread, in the channel itself, or with a reaction?
 * Haven only stores Slack messages that mention him, so his answer is usually not stored.
 */
async function slackAnswered(t: OwedThread, msgs: Msg[]) {
  const [channel, rootTs] = (t.external_id ?? "").split(":");
  if (!channel || !rootTs) return null;
  const { data: acct } = await adminClient().from("connected_accounts").select("id, external_account_id").eq("id", t.account_id).maybeSingle();
  if (!acct) return null;
  const team = await teamState(acct.external_account_id);
  const token = await getSecret(acct.id, "user_token");
  if (!team || !token) return null;
  const lastIn = [...msgs].reverse().find((m) => m.direction === "inbound");
  const after = lastIn ? (new Date(lastIn.sent_at).getTime() / 1000).toFixed(6) : rootTs;
  const me = team.userId;

  const thread = await slackApi<{ messages: { user?: string; ts: string; reactions?: { name: string; users: string[] }[] }[] }>("conversations.replies", token, { channel, ts: rootTs, limit: 100 });
  if (thread.messages.some((m) => m.user === me && Number(m.ts) > Number(after)))
    return { status: "waiting" as const, kind: "slack_thread", reason: "You replied in the Slack thread" };
  if (thread.messages.some((m) => (m.reactions ?? []).some((r) => r.users.includes(me)) && Number(m.ts) >= Number(rootTs)))
    return { status: "fyi" as const, kind: "slack_reaction", reason: "You reacted to it in Slack" };
  // A top-level post in the channel within a day of the ask (in a DM, any later message).
  const isDm = channel.startsWith("D");
  const latest = isDm ? undefined : (Number(after) + 86_400).toFixed(6);
  const hist = await slackApi<{ messages: { user?: string; ts: string }[] }>("conversations.history", token, { channel, oldest: after, latest, limit: 200 });
  if (hist.messages.some((m) => m.user === me))
    return { status: "waiting" as const, kind: "slack_channel", reason: "You answered in the channel after the ask" };
  return null;
}

/** Nitya: "I've replied" (or "no reply needed") on one thread. */
export async function settleThreadByHand(threadId: string, how: "replied" | "no_reply"): Promise<void> {
  await adminClient()
    .from("threads")
    .update({
      status: how === "replied" ? "waiting" : "fyi",
      reply_settled_at: new Date().toISOString(),
      reply_settled_reason: how === "replied" ? "You said you replied" : "You said no reply is needed",
    })
    .eq("id", threadId);
}

/** Undo a settle Martha got wrong: back on the "waiting on your reply" list. */
export async function reopenReply(threadId: string): Promise<void> {
  await adminClient().from("threads").update({ status: "needs_reply", reply_settled_at: null, reply_settled_reason: null }).eq("id", threadId);
}
