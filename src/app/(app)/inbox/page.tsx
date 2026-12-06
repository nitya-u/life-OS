import { Suspense } from "react";
import { Loading } from "@/components/Loading";
import { PageHeader, Section, Empty } from "@/components/ui/Page";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { serverClient } from "@/lib/supabase/server";
import { acceptTask, completeTask, delegateTask, dismissTask, reopenTask } from "../actions";
import { TaskChat } from "@/components/life/TaskChat";
import { fmtDay } from "@/lib/time";
import { nowMs, since } from "@/lib/life/format";

type InboxTask = {
  id: string;
  title: string;
  details: string | null;
  priority: number;
  due_at: string | null;
  owner: string;
  source_quote: string | null;
  delegate_reason: string | null;
  businesses: { name: string } | null;
  suggested: { id: string; name: string } | null;
  threads: { subject: string | null; connected_accounts: { external_account_id: string } | null } | null;
};

async function InboxContent() {
  const db = await serverClient();
  const [{ data: tasks }, { data: replies }, { data: closed }] = await Promise.all([
    db
      .from("tasks")
      .select(
        "id, title, details, priority, due_at, owner, source_quote, delegate_reason, businesses(name), suggested:people!tasks_suggested_delegate_id_fkey(id, name), threads(subject, connected_accounts(external_account_id))",
      )
      .eq("status", "inbox")
      .order("priority")
      .order("created_at", { ascending: false })
      .limit(100),
    db.from("threads").select("id, subject, summary, last_message_at, businesses(name), connected_accounts(external_account_id)").eq("status", "needs_reply").order("last_message_at", { ascending: false }).limit(30),
    db.from("tasks").select("id, title, closed_reason, completed_at").eq("closed_by", "martha").gte("completed_at", new Date(nowMs() - 7 * 86_400_000).toISOString()).order("completed_at", { ascending: false }).limit(20),
  ]);

  const groups = new Map<string, InboxTask[]>();
  for (const t of (tasks ?? []) as unknown as InboxTask[]) {
    const key = t.businesses?.name ?? "Unsorted";
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }

  return (
    <>
      <PageHeader title="Inbox" sub="New asks Martha found across every account. Keep, hand off, or drop." />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="space-y-4">
          {groups.size === 0 && (
            <Section>
              <Empty>Nothing new. Asks from email, Slack and ClickUp land here first.</Empty>
            </Section>
          )}
          {[...groups.entries()].map(([business, list]) => (
            <Section key={business} title={`${business} · ${list.length}`}>
              <ul className="divide-y divide-line">
                {list.map((t) => (
                  <li key={t.id} className="py-3 first:pt-0">
                    <p className="text-sm font-medium">{t.title}</p>
                    {t.details && <p className="mt-0.5 text-sm text-muted">{t.details}</p>}
                    {t.source_quote && <blockquote className="mt-1 border-l-2 border-line pl-2 text-xs italic text-muted">“{t.source_quote}”</blockquote>}
                    <p className="mt-1 text-xs text-faint">
                      P{t.priority}
                      {t.due_at ? ` · due ${fmtDay(t.due_at)}` : ""}
                      {t.threads?.subject ? ` · ${t.threads.subject}` : ""}
                      {t.threads?.connected_accounts ? ` · ${t.threads.connected_accounts.external_account_id}` : ""}
                      {t.owner === "someone_else" ? " · waiting on them" : ""}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <form action={acceptTask.bind(null, t.id)}>
                        <button className="btn btn-sm">I&apos;ll do it</button>
                      </form>
                      {t.suggested && (
                        <form action={delegateTask.bind(null, t.id, t.suggested.id)}>
                          <button className="btn-quiet btn-sm" title={t.delegate_reason ?? ""}>
                            Hand to {t.suggested.name}
                          </button>
                        </form>
                      )}
                      <form action={completeTask.bind(null, t.id)}>
                        <button className="btn-quiet btn-sm">Done already</button>
                      </form>
                      <form action={dismissTask.bind(null, t.id)}>
                        <button className="btn-quiet btn-sm">Not a task</button>
                      </form>
                      <TaskChat taskId={t.id} />
                    </div>
                  </li>
                ))}
              </ul>
            </Section>
          ))}
        </div>

        <div className="space-y-4">
        {!!closed?.length && (
          <Section title={`Closed by Martha this week · ${closed.length}`}>
            <p className="mb-2 text-xs text-muted">Later emails showed these were handled. Reopen any she got wrong, and tell her why so she learns.</p>
            <ul className="divide-y divide-line">
              {closed.map((c) => (
                <li key={c.id} className="flex items-start justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="text-sm text-muted line-through decoration-faint">{c.title}</p>
                    {c.closed_reason && <p className="text-xs text-faint">{c.closed_reason}</p>}
                  </div>
                  <form action={reopenTask.bind(null, c.id)}>
                    <button className="btn-quiet btn-sm">Reopen</button>
                  </form>
                </li>
              ))}
            </ul>
          </Section>
        )}
        <Section title={`Waiting on your reply · ${replies?.length ?? 0}`}>
          {replies?.length ? (
            <ul className="divide-y divide-line">
              {replies.map((r) => (
                <li key={r.id} id={`t-${r.id}`} className="scroll-mt-24 py-3 first:pt-0">
                  <p className="text-sm font-medium">{r.subject ?? "(no subject)"}</p>
                  {r.summary && <p className="mt-0.5 text-sm text-muted">{r.summary}</p>}
                  <p className="mt-1 text-xs text-faint">
                    {[(r.businesses as unknown as { name: string } | null)?.name, (r.connected_accounts as unknown as { external_account_id: string } | null)?.external_account_id, r.last_message_at ? since(r.last_message_at) : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <OpenMartha className="btn-quiet btn-sm mt-2" send prompt={`Draft a reply to the thread "${r.subject ?? ""}" (thread id ${r.id}) from the account it arrived on.`}>
                    Draft a reply
                  </OpenMartha>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No one is waiting on a reply.</Empty>
          )}
        </Section>
        </div>
      </div>
    </>
  );
}

export default function InboxPage() {
  return (
    <Suspense fallback={<Loading />}>
      <InboxContent />
    </Suspense>
  );
}
