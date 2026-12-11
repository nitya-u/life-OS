import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { Loading } from "@/components/Loading";
import { PageHeader, Section, Empty } from "@/components/ui/Page";
import { Submit } from "@/components/ui/Submit";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { TaskChat } from "@/components/life/TaskChat";
import { TaskClear } from "@/components/life/TaskClear";
import { SuggestionList } from "@/components/life/blocks";
import { suggestions } from "@/lib/life/data";
import { horizonOf } from "@/lib/life/horizon";
import { CalendarRail } from "./calendar";
import { serverClient } from "@/lib/supabase/server";
import { fmtDay } from "@/lib/time";
import { nowMs, since } from "@/lib/life/format";
import { REPLY_WINDOW_DAYS } from "@/lib/life/replies-rules";
import { acceptTask, completeTask, reopenTask } from "../actions";
import { delegateTo, movePriority, pushToTomorrow, refreshSuggestions, takeBack } from "../life-actions";
import { markReplied, noReplyNeeded, putBackReply, refreshTasks } from "./actions";

type Tab = "sort" | "mine" | "team" | "replies" | "closed";
type Src = "all" | "clickup" | "email" | "slack" | "meeting" | "haven";

const TABS: { key: Tab; label: string; hint: string }[] = [
  { key: "mine", label: "On my plate", hint: "Yours to do, from ClickUp and email together. Tell Martha how to handle any of them." },
  { key: "sort", label: "To sort", hint: `New asks Martha found in the last ${REPLY_WINDOW_DAYS} days. Keep, hand off, or clear.` },
  { key: "replies", label: "Replies owed", hint: "People waiting on you. Martha checks every account's sent mail and Slack, and clears what you've answered." },
  { key: "team", label: "With the team", hint: "Handed off or waiting on someone else." },
  { key: "closed", label: "Closed", hint: "Closed in the last 7 days, in Haven or ClickUp. Reopen anything closed by mistake." },
];
const SOURCES: { key: Src; label: string }[] = [
  { key: "all", label: "All" },
  { key: "clickup", label: "ClickUp" },
  { key: "email", label: "Email" },
  { key: "slack", label: "Slack" },
  { key: "meeting", label: "Meetings" },
  { key: "haven", label: "Added in Haven" },
];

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
  completed_at: string | null;
  updated_at: string;
  closed_by: string | null;
  closed_reason: string | null;
  sync_error: string | null;
  last_update_text: string | null;
  last_update_by: string | null;
  last_update_at: string | null;
  synced_at: string | null;
  horizon: string | null;
  blocked_on: string | null;
  blocking_others: boolean;
  businesses: { name: string; slug: string } | null;
  assignee: { name: string } | null;
  suggested: { id: string; name: string } | null;
  threads: { id: string; subject: string | null; source: string; last_message_at: string | null; connected_accounts: { external_account_id: string } | null } | null;
};

const COLS =
  "id, title, details, status, priority, due_at, owner, source, external_url, source_quote, created_at, completed_at, updated_at, closed_by, closed_reason, sync_error, synced_at, last_update_text, last_update_by, last_update_at, horizon, blocked_on, blocking_others, businesses(name, slug), assignee:people!tasks_assignee_id_fkey(name), suggested:people!tasks_suggested_delegate_id_fkey(id, name), threads(id, subject, source, last_message_at, connected_accounts(external_account_id))";

function srcOf(t: Row): Exclude<Src, "all"> {
  if (t.source === "clickup") return "clickup";
  const s = t.threads?.source;
  if (s === "gmail" || s === "outlook") return "email";
  if (s === "slack") return "slack";
  if (s === "meeting") return "meeting";
  return "haven";
}
const SRC_LABEL: Record<Exclude<Src, "all">, string> = { clickup: "ClickUp", email: "Email", slack: "Slack", meeting: "Meeting", haven: "Haven" };

const DAY = 86_400_000;
const recent = (iso: string | null | undefined, days: number, now: number) => !!iso && now - new Date(iso).getTime() <= days * DAY;

async function TasksContent({ searchParams }: { searchParams: PageProps<"/tasks">["searchParams"] }) {
  const sp = await searchParams;
  const tab = (TABS.some((t) => t.key === sp.tab) ? sp.tab : "mine") as Tab;
  const src = (SOURCES.some((s) => s.key === sp.src) ? sp.src : "all") as Src;
  const showOld = sp.all === "1";
  const biz = typeof sp.biz === "string" ? sp.biz : null;
  const cal = sp.cal === "week" ? "week" : "day";
  const plateAll = sp.plate === "all";
  await io();
  const now = nowMs();
  const db = await serverClient();
  const weekAgo = new Date(now - 7 * DAY).toISOString();

  const [{ data: open }, { data: closed }, { data: replies }, { data: cleared }, { data: people }, { data: bizRows }] = await Promise.all([
    db.from("tasks").select(COLS).in("status", ["inbox", "todo", "doing", "waiting"]).order("priority").order("due_at", { ascending: true, nullsFirst: false }).limit(500),
    db.from("tasks").select(COLS).in("status", ["done", "dropped"]).or(`completed_at.gte.${weekAgo},and(completed_at.is.null,updated_at.gte.${weekAgo})`).order("updated_at", { ascending: false }).limit(150),
    db.from("threads").select("id, subject, summary, source, last_message_at, businesses(name), connected_accounts(external_account_id)").eq("status", "needs_reply").order("last_message_at", { ascending: false }).limit(60),
    db.from("threads").select("id, subject, reply_settled_reason, reply_settled_at").not("reply_settled_at", "is", null).gte("reply_settled_at", weekAgo).order("reply_settled_at", { ascending: false }).limit(25),
    db.from("people").select("id, name").eq("is_team", true).eq("can_delegate_to", true).order("name"),
    db.from("businesses").select("id, slug, name, focus").eq("active", true).neq("slug", "personal").order("priority", { ascending: true, nullsFirst: false }).order("name"),
  ]);
  const team = (people ?? []) as { id: string; name: string }[];
  const rahela = team.find((p) => /^rahela/i.test(p.name)) ?? null;
  const allBiz = (open ?? []) as unknown as Row[];
  // Business chips replace the Priorities and business pages (Nitya, 9 Dec): click one to see only its work.
  const businesses = (bizRows ?? []) as { id: string; slug: string; name: string; focus: string | null }[];
  const personal = { id: "personal", slug: "personal", name: "Personal", focus: null as string | null };
  const chips = [...businesses, personal].map((b) => ({ ...b, n: allBiz.filter((t) => (t.businesses?.slug ?? "personal") === b.slug && t.status !== "waiting" && t.owner !== "delegate").length }));
  const all = biz ? allBiz.filter((t) => (t.businesses?.slug ?? "personal") === biz) : allBiz;
  const bizOn = biz ? chips.find((c) => c.slug === biz) ?? null : null;

  // To sort: recent asks for Nitya. "Track X's work" items and anything older than the window
  // stay out unless he asks to see them; most of those were settled before Haven saw them.
  const sortAll = all.filter((t) => t.status === "inbox");
  const fresh = (t: Row) => recent(t.threads?.last_message_at ?? t.created_at, REPLY_WINDOW_DAYS, now) && t.owner !== "someone_else";
  const sortRows = showOld ? sortAll : sortAll.filter(fresh);
  const hiddenSort = sortAll.length - sortRows.length;
  const mine = all.filter((t) => (t.status === "todo" || t.status === "doing") && t.owner === "me");
  // The phone shows only today's work on your plate unless asked for the rest (Nitya, 9 Dec).
  const todayIds = new Set(mine.filter((t) => horizonOf(t, now).horizon === "today").map((t) => t.id));
  const teamRows = all.filter((t) => t.status === "waiting" || (t.status !== "inbox" && t.owner === "delegate"));
  const closedRows = (closed ?? []) as unknown as Row[];

  const bySrc = (rows: Row[]) => (src === "all" ? rows : rows.filter((t) => srcOf(t) === src));
  const counts: Record<Tab, number> = { sort: sortRows.length, mine: mine.length, team: teamRows.length, replies: replies?.length ?? 0, closed: closedRows.length };
  const rows = bySrc({ sort: sortRows, mine, team: teamRows, closed: closedRows, replies: [] as Row[] }[tab]);
  const href = (p: Partial<{ tab: Tab; src: Src; all: string; biz: string; cal: string; plate: string }>) => {
    const b = p.biz !== undefined ? p.biz : biz;
    const c = p.cal ?? cal;
    const q = new URLSearchParams({ tab: p.tab ?? tab, ...((p.src ?? src) !== "all" ? { src: p.src ?? src } : {}), ...(p.all ? { all: p.all } : {}), ...(b ? { biz: b } : {}), ...(c === "week" ? { cal: c } : {}), ...(p.plate ? { plate: p.plate } : {}) });
    return `/tasks?${q}`;
  };
  const sugg = tab === "team" ? await suggestions(db, 10) : [];
  const pendingPush = all.concat(closedRows).filter((t) => t.source === "clickup" && t.synced_at && new Date(t.updated_at).getTime() - new Date(t.synced_at).getTime() > 2000).length;

  return (
    <>
      <PageHeader
        title="Tasks"
        sub="Everything on your list from ClickUp, email, Slack and meetings, in one place."
        right={
          <>
            <Link href="/calendar?view=day" className="btn-quiet lg:hidden">
              Calendar
            </Link>
            <form action={refreshTasks}>
              <Submit className="btn-quiet" pending="Checking…">
                Check again now
              </Submit>
            </form>
          </>
        }
      />

      {/* Business priority (was the Priorities page): chips in your order, click to filter. Desktop only. */}
      <div className="mb-3 hidden flex-wrap items-center gap-1.5 lg:flex" aria-label="Businesses in priority order">
        <span className="label mr-1">Priority</span>
        <Link href={href({ biz: "" })} className={`chip ${!biz ? "bg-ink text-bg" : "hover:text-ink"}`}>
          All
        </Link>
        {chips.map((c, i) => (
          <Link key={c.slug} href={href({ biz: c.slug })} className={`chip ${biz === c.slug ? "bg-ink text-bg" : "hover:text-ink"}`}>
            {c.slug !== "personal" && <span className="opacity-60">{i + 1}</span>} {c.name} <span className="tabular-nums opacity-60">{c.n}</span>
          </Link>
        ))}
        <details className="relative">
          <summary className="chip cursor-pointer list-none text-muted hover:text-ink [&::-webkit-details-marker]:hidden">Reorder</summary>
          <ol className="card absolute left-0 top-8 z-20 w-72 space-y-0.5 p-2 shadow-lg">
            {businesses.map((b, i) => (
              <li key={b.slug} className="flex items-center gap-1 text-sm">
                <span className="w-5 text-right text-xs tabular-nums text-muted">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate">{b.name}</span>
                <form action={movePriority.bind(null, b.slug, -1)}>
                  <button aria-label={`Move ${b.name} up`} className="btn-quiet btn-sm" disabled={i === 0}>
                    ↑
                  </button>
                </form>
                <form action={movePriority.bind(null, b.slug, 1)}>
                  <button aria-label={`Move ${b.name} down`} className="btn-quiet btn-sm" disabled={i === businesses.length - 1}>
                    ↓
                  </button>
                </form>
              </li>
            ))}
          </ol>
        </details>
        <OpenMartha className="chip text-muted hover:text-ink" mode="recalibrate" prompt="Here's what's changed: ">
          Tell Martha what&apos;s changing
        </OpenMartha>
      </div>
      {bizOn?.focus && <p className="mb-3 hidden text-sm text-muted lg:block">Focus for {bizOn.name}: {bizOn.focus}</p>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] 2xl:grid-cols-[minmax(0,1fr)_440px]">
      <div className="min-w-0">
      <nav className="-mx-1 mb-3 flex gap-1 overflow-x-auto px-1 pb-1" aria-label="Task views">
        {TABS.map((t) => (
          <Link key={t.key} href={href({ tab: t.key, all: "" })} className={`btn-sm shrink-0 rounded-md px-2.5 py-1 text-sm ${t.key === "closed" ? "max-lg:hidden" : ""} ${tab === t.key ? "bg-ink text-bg" : "border border-line text-muted hover:text-ink"}`} aria-current={tab === t.key ? "page" : undefined}>
            {t.key === "mine" ? (
              <>
                <span className="lg:hidden">Today</span>
                <span className="max-lg:hidden">{t.label}</span> <span className="tabular-nums opacity-70 lg:hidden">{todayIds.size}</span>
                <span className="tabular-nums opacity-70 max-lg:hidden">{counts.mine}</span>
              </>
            ) : (
              <>
                {t.key === "replies" ? <><span className="lg:hidden">Replies</span><span className="max-lg:hidden">{t.label}</span></> : t.key === "team" ? <><span className="lg:hidden">Team</span><span className="max-lg:hidden">{t.label}</span></> : t.label} <span className="tabular-nums opacity-70">{counts[t.key]}</span>
              </>
            )}
          </Link>
        ))}
      </nav>
      {tab !== "replies" && (
        <div className="mb-3 hidden flex-wrap gap-1 lg:flex" aria-label="Filter by where it came from">
          {SOURCES.map((s) => (
            <Link key={s.key} href={href({ src: s.key })} className={`chip ${src === s.key ? "bg-ink text-bg" : "hover:text-ink"}`}>
              {s.label}
            </Link>
          ))}
        </div>
      )}
      <p className="mb-3 text-sm text-muted max-lg:text-xs">
        {TABS.find((t) => t.key === tab)!.hint}
        {pendingPush > 0 && tab !== "replies" ? ` ${pendingPush} change${pendingPush === 1 ? " is" : "s are"} on the way to ClickUp (a few seconds, at most 10 minutes).` : ""}
      </p>

      {tab === "replies" ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <Section title={`Waiting on your reply · ${replies?.length ?? 0}`}>
            {replies?.length ? (
              <ul className="divide-y divide-line">
                {replies.map((r) => (
                  <li key={r.id} id={`t-${r.id}`} className="scroll-mt-24 py-3 first:pt-0">
                    <p className="text-sm font-medium">{r.subject ?? "(no subject)"}</p>
                    {r.summary && <p className="mt-0.5 text-sm text-muted">{r.summary}</p>}
                    <p className="mt-1 text-xs text-faint">
                      {[
                        r.source === "slack" ? "Slack" : (r.connected_accounts as unknown as { external_account_id: string } | null)?.external_account_id,
                        (r.businesses as unknown as { name: string } | null)?.name,
                        r.last_message_at ? `${since(r.last_message_at)} ago` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <OpenMartha className="btn btn-sm" send prompt={`Draft a reply to the thread "${r.subject ?? ""}" (thread id ${r.id}) from the account it arrived on.`}>
                        Draft a reply
                      </OpenMartha>
                      <form action={markReplied.bind(null, r.id)}>
                        <button className="btn-quiet btn-sm">I replied</button>
                      </form>
                      <form action={noReplyNeeded.bind(null, r.id)}>
                        <button className="btn-quiet btn-sm">No reply needed</button>
                      </form>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>No one is waiting on a reply.</Empty>
            )}
          </Section>
          <Section title={`Cleared this week · ${cleared?.length ?? 0}`}>
            <p className="mb-2 text-xs text-muted">Threads Martha (or you) took off the list, and why. Put back any she got wrong.</p>
            {cleared?.length ? (
              <ul className="divide-y divide-line">
                {cleared.map((c) => (
                  <li key={c.id} className="flex items-start justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm text-muted">{c.subject ?? "(no subject)"}</p>
                      <p className="text-xs text-faint">{c.reply_settled_reason}</p>
                    </div>
                    <form action={putBackReply.bind(null, c.id)}>
                      <button className="btn-quiet btn-sm">Put back</button>
                    </form>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>Nothing cleared yet.</Empty>
            )}
          </Section>
        </div>
      ) : (
        <>
        {tab === "team" && (
          <Section
            title={`Martha suggests handing off · ${sugg.length}`}
            className="mb-4"
            right={
              <form action={refreshSuggestions}>
                <Submit className="btn-quiet btn-sm" pending="Looking…">
                  Find more
                </Submit>
              </form>
            }
          >
            <SuggestionList items={sugg} empty="Nothing to suggest right now. Martha looks again as new work comes in." />
          </Section>
        )}
        <Section>
          {rows.length ? (
            <ul className="divide-y divide-line">
              {rows.map((t) => (
                <TaskRow key={t.id} t={t} tab={tab} team={team} rahela={rahela} now={now} phoneHidden={tab === "mine" && !plateAll && !todayIds.has(t.id)} />
              ))}
            </ul>
          ) : (
            <Empty>{tab === "sort" ? "Nothing new to sort." : tab === "mine" ? "Nothing on your plate here." : tab === "team" ? "Nothing handed off right now." : "Nothing closed this week."}</Empty>
          )}
          {tab === "mine" && !plateAll && rows.length > todayIds.size && (
            <p className="pt-3 text-center text-xs text-muted lg:hidden">
              {todayIds.size === 0 ? "Nothing marked for today. " : ""}
              <Link href={href({ plate: "all" })} className="underline">
                Show all {rows.length} on your plate
              </Link>
            </p>
          )}
          {tab === "sort" && hiddenSort > 0 && (
            <p className="mt-3 border-t border-line pt-3 text-xs text-muted">
              {showOld ? (
                <Link href={href({ all: "" })} className="underline">Hide older and tracking-only items</Link>
              ) : (
                <>
                  {hiddenSort} older or tracking-only item{hiddenSort === 1 ? "" : "s"} hidden (from mail older than {REPLY_WINDOW_DAYS} days, or other people&apos;s work).{" "}
                  <Link href={href({ all: "1" })} className="underline">Show them</Link>
                </>
              )}
            </p>
          )}
        </Section>
        </>
      )}
      </div>
      {/* The calendar beside the list (was the Today and Week plan pages). Desktop only. */}
      <aside className="hidden min-w-0 lg:block">
        <Suspense fallback={<div className="card h-96" />}>
          <CalendarRail view={cal} href={(c) => href({ cal: c })} />
        </Suspense>
      </aside>
      </div>
    </>
  );
}

function TaskRow({ t, tab, team, rahela, now, phoneHidden = false }: { t: Row; tab: Tab; team: { id: string; name: string }[]; rahela: { id: string; name: string } | null; now: number; phoneHidden?: boolean }) {
  const s = srcOf(t);
  const overdue = t.due_at && new Date(t.due_at).getTime() < now && tab !== "closed";
  const meta = [
    t.businesses?.name,
    t.due_at ? `${overdue ? "overdue, " : ""}due ${fmtDay(t.due_at)}` : null,
    t.assignee && t.owner === "delegate" ? `with ${t.assignee.name}` : null,
    t.owner === "someone_else" ? "their work, you're tracking" : null,
    t.threads?.connected_accounts?.external_account_id,
    tab === "closed" ? (t.closed_reason ?? (t.closed_by ? `closed via ${t.closed_by === "me" ? "Haven" : t.closed_by}` : s === "clickup" ? "closed in ClickUp" : null)) : `${since(t.created_at)} old`,
  ].filter(Boolean);

  return (
    <li className={`py-3 first:pt-0 ${phoneHidden ? "max-lg:hidden" : ""}`}>
      <div className="flex items-start gap-2">
        <span className={`chip mt-0.5 shrink-0 ${t.priority === 1 ? "text-red-400" : ""}`} title={`Priority ${t.priority}`}>
          P{t.priority}
        </span>
        <div className="min-w-0 flex-1">
          <p className={`text-sm font-medium ${tab === "closed" ? "text-muted line-through decoration-faint" : ""}`}>{t.title}</p>
          {tab !== "closed" && t.details && <p className="mt-0.5 line-clamp-2 text-sm text-muted">{t.details}</p>}
          {t.last_update_text && tab !== "sort" && (
            <p className="mt-1 rounded-md bg-surface px-2 py-1 text-xs text-muted">
              <span className="font-medium text-ink">{t.last_update_by ?? "Update"}</span>
              {t.last_update_at ? ` · ${since(t.last_update_at)} ago` : ""}: {t.last_update_text.length > 280 ? `${t.last_update_text.slice(0, 280)}…` : t.last_update_text}
            </p>
          )}
          {tab === "sort" && t.source_quote && <blockquote className="mt-1 border-l-2 border-line pl-2 text-xs italic text-muted">“{t.source_quote}”</blockquote>}
          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-faint">
            {t.external_url ? (
              <a href={t.external_url} target="_blank" rel="noreferrer" className="chip hover:text-ink">
                {SRC_LABEL[s]} ↗
              </a>
            ) : (
              <span className="chip">{SRC_LABEL[s]}</span>
            )}
            {t.threads?.subject && s !== "clickup" && <span className="truncate">{t.threads.subject}</span>}
            {meta.length > 0 && <span>{meta.join(" · ")}</span>}
            {t.sync_error && <span className="text-red-400" title={t.sync_error}>ClickUp didn&apos;t take the last change</span>}
          </p>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-start gap-1.5 pl-9">
        {tab === "closed" ? (
          <form action={reopenTask.bind(null, t.id)}>
            <button className="btn-quiet btn-sm">Reopen</button>
          </form>
        ) : tab === "team" ? (
          <>
            <OpenMartha className="btn-quiet btn-sm" send prompt={`Draft a short chaser to ${t.assignee?.name ?? "whoever has it"} about "${t.title}". Show me before sending.`}>
              Chase
            </OpenMartha>
            <form action={completeTask.bind(null, t.id)}>
              <button className="btn-quiet btn-sm">Done</button>
            </form>
            {t.owner === "delegate" && (
              <form action={takeBack.bind(null, t.id)}>
                <button className="btn-quiet btn-sm">Take back</button>
              </form>
            )}
            <TaskChat taskId={t.id} />
          </>
        ) : (
          <>
            {tab === "sort" && (
              <form action={acceptTask.bind(null, t.id)}>
                <button className="btn btn-sm">I&apos;ll do it</button>
              </form>
            )}
            <form action={completeTask.bind(null, t.id)}>
              <button className={tab === "sort" ? "btn-quiet btn-sm" : "btn btn-sm"}>{tab === "sort" ? "Done already" : "Done"}</button>
            </form>
            {tab === "mine" && (
              <form action={pushToTomorrow.bind(null, t.id)}>
                <button className="btn-quiet btn-sm">Tomorrow</button>
              </form>
            )}
            <HandOff t={t} team={team} rahela={rahela} />
            <TaskClear taskId={t.id} title={t.title} />
            <TaskChat taskId={t.id} />
          </>
        )}
      </div>
    </li>
  );
}

/**
 * Hand a task to anyone on the team (Nitya, 8 Dec): it stays in Nitya's Tasks assigned to Rahela, who tracks it,
 * and the person gets the brief with the full context on Slack from Nitya.
 */
function HandOff({ t, team, rahela }: { t: Row; team: { id: string; name: string }[]; rahela: { id: string; name: string } | null }) {
  if (!team.length) return null;
  const first = t.suggested ?? rahela ?? null;
  return (
    <details className="group">
      <summary className="btn-quiet btn-sm cursor-pointer list-none [&::-webkit-details-marker]:hidden">{first ? `Hand to ${first.name.split(" ")[0]}…` : "Hand off…"}</summary>
      <form action={delegateTo.bind(null, t.id)} className="mt-2 w-full space-y-2 rounded-lg border border-line bg-surface p-2.5 sm:w-96">
        <select name="person_id" defaultValue={first?.id} className="field h-8 py-0 text-xs" aria-label={`Hand "${t.title}" to`}>
          {team.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <p className="text-[11px] text-muted">
          They get your brief with the full context on Slack from you. In ClickUp it stays in Nitya&apos;s Tasks, assigned to {rahela ? "Rahela" : "your EA"} to track, with a note saying who has it.
        </p>
        <textarea name="brief" rows={2} className="field w-full resize-y text-sm" placeholder="Brief: what you need and by when" aria-label={`Brief for "${t.title}"`} />
        <Submit className="btn btn-sm" pending="Handing off…">
          Hand off
        </Submit>
      </form>
    </details>
  );
}

export default function TasksPage(props: PageProps<"/tasks">) {
  return (
    <Suspense fallback={<Loading />}>
      <TasksContent searchParams={props.searchParams} />
    </Suspense>
  );
}
