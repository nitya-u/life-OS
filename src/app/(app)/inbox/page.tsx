import { Suspense } from "react";
import { Loading } from "@/components/Loading";
import { serverClient } from "@/lib/supabase/server";
import { acceptTask, delegateTask, dismissTask } from "../actions";
import { fmtDay } from "@/lib/time";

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
  const [{ data: tasks }, { data: replies }] = await Promise.all([
    db
      .from("tasks")
      .select(
        "id, title, details, priority, due_at, owner, source_quote, delegate_reason, businesses(name), suggested:people!tasks_suggested_delegate_id_fkey(id, name), threads(subject, connected_accounts(external_account_id))",
      )
      .eq("status", "inbox")
      .order("priority")
      .order("created_at", { ascending: false })
      .limit(100),
    db.from("threads").select("id, subject, summary, last_message_at, businesses(name)").eq("status", "needs_reply").order("last_message_at", { ascending: false }).limit(20),
  ]);

  const groups = new Map<string, InboxTask[]>();
  for (const t of (tasks ?? []) as unknown as InboxTask[]) {
    const key = t.businesses?.name ?? "Unsorted";
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }

  return (
    <>
      <h1 className="text-2xl font-semibold">Inbox → Tasks</h1>
      {groups.size === 0 && <p className="text-sm text-slate-500">Nothing new. Captured asks from email will show up here.</p>}
      {[...groups.entries()].map(([business, list]) => (
        <section key={business} className="card space-y-3">
          <h2 className="text-sm font-semibold text-slate-500">{business}</h2>
          {list.map((t) => (
            <article key={t.id} className="border-t border-slate-100 pt-3 first:border-0 first:pt-0 dark:border-slate-800">
              <p className="font-medium">{t.title}</p>
              {t.details && <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{t.details}</p>}
              {t.source_quote && <blockquote className="mt-1 border-l-2 border-slate-200 pl-2 text-xs italic text-slate-500">“{t.source_quote}”</blockquote>}
              <p className="mt-1 text-xs text-slate-400">
                P{t.priority}
                {t.due_at ? ` · due ${fmtDay(t.due_at)}` : ""}
                {t.threads?.subject ? ` · ${t.threads.subject}` : ""}
                {t.threads?.connected_accounts ? ` · ${t.threads.connected_accounts.external_account_id}` : ""}
                {t.owner === "someone_else" ? " · waiting on them" : ""}
              </p>
              <div className="mt-2 flex flex-wrap gap-2 text-sm">
                <form action={acceptTask.bind(null, t.id)}>
                  <button className="rounded-full bg-sky-600 px-3 py-1 text-white">I&apos;ll do it</button>
                </form>
                {t.suggested && (
                  <form action={delegateTask.bind(null, t.id, t.suggested.id)}>
                    <button className="rounded-full bg-emerald-600 px-3 py-1 text-white" title={t.delegate_reason ?? ""}>
                      Delegate to {t.suggested.name}
                    </button>
                  </form>
                )}
                <form action={dismissTask.bind(null, t.id)}>
                  <button className="rounded-full bg-slate-200 px-3 py-1 dark:bg-slate-800">Not a task</button>
                </form>
              </div>
            </article>
          ))}
        </section>
      ))}

      {!!replies?.length && (
        <section className="card">
          <h2 className="text-sm font-semibold text-slate-500">Waiting on your reply</h2>
          <ul className="mt-2 space-y-2 text-sm">
            {replies.map((r) => (
              <li key={r.id}>
                <p className="font-medium">{r.subject}</p>
                <p className="text-slate-500">{r.summary}</p>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-400">One-tap reply drafts arrive in Week 2.</p>
        </section>
      )}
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
