import { Suspense } from "react";
import Link from "next/link";
import { Loading } from "@/components/Loading";
import { PageHeader, Section, Empty } from "@/components/ui/Page";
import { Submit } from "@/components/ui/Submit";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { LaneDot, SuggestionList } from "@/components/life/blocks";
import { TaskClear } from "@/components/life/TaskClear";
import { db, iAmWaitingOn, myOpenTasks, suggestions } from "@/lib/life/data";
import { since } from "@/lib/life/format";
import { delegateTo, refreshSuggestions, takeBack } from "../life-actions";

async function DelegateContent() {
  const d = await db();
  const [sugg, mine, theirs, { data: people }] = await Promise.all([
    suggestions(d, 20),
    myOpenTasks(d),
    iAmWaitingOn(d),
    d.from("people").select("id, name, role, strengths, businesses(name)").eq("is_team", true).eq("can_delegate_to", true).order("name"),
  ]);
  const team = (people ?? []) as unknown as { id: string; name: string; role: string | null; strengths: string | null; businesses: { name: string } | null }[];
  const suggestedIds = new Set(sugg.map((s) => s.tasks?.id));
  const rahela = team.find((p) => /^rahela/i.test(p.name));
  const candidates = mine.filter((t) => !suggestedIds.has(t.id) && t.lane !== "family" && t.lane !== "fitness").slice(0, 25);

  return (
    <>
      <PageHeader
        title="Delegate"
        sub="Martha suggests what to hand off and to whom, so your time goes to what only you can do."
        right={
          <>
            <OpenMartha className="btn-quiet" mode="teach" send prompt="I want to teach you who on my team is good at what, so your delegation suggestions get better.">
              Teach Martha about the team
            </OpenMartha>
            <form action={refreshSuggestions}>
              <Submit pending="Looking…">Find more to delegate</Submit>
            </form>
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={`Martha suggests · ${sugg.length}`}>
          <SuggestionList items={sugg} empty="No suggestions yet. Martha needs your team list (Settings, or ClickUp once connected) to suggest people." />
        </Section>
        <Section title={`Handed off · ${theirs.length}`}>
          {theirs.length ? (
            <ul>
              {theirs.map((t) => (
                <li key={t.id} className="row">
                  <LaneDot lane={t.lane} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{t.title}</span>
                    <span className="block truncate text-[11px] text-muted">{[t.assignee?.name, t.business?.name, `${since(t.created_at)} ago`].filter(Boolean).join(" · ")}</span>
                  </span>
                  <OpenMartha className="btn-quiet btn-sm" send prompt={`Draft a short chaser to ${t.assignee?.name ?? "the owner"} about "${t.title}". Show me before sending.`}>
                    Chase
                  </OpenMartha>
                  <form action={takeBack.bind(null, t.id)}>
                    <button className="btn-quiet btn-sm">Take back</button>
                  </form>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Nothing handed off right now.</Empty>
          )}
        </Section>
        <Section title="Your tasks: hand any of these off?" className="lg:col-span-2">
          {candidates.length && team.length ? (
            <ul>
              {candidates.map((t) => (
                <li key={t.id} className="row flex-wrap items-start">
                  <LaneDot lane={t.lane} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm">{t.title}</span>
                    <span className="block text-[11px] text-muted">{[t.business?.name, t.source === "clickup" ? "Nitya's Tasks: goes via Rahela" : null].filter(Boolean).join(" · ")}</span>
                  </span>
                  <div className="flex w-full flex-wrap items-start gap-1.5 pl-5 sm:w-auto sm:pl-0">
                    {t.source === "clickup" ? (
                      rahela ? (
                        <form action={delegateTo.bind(null, t.id)} className="flex w-full flex-wrap gap-1.5 sm:w-auto">
                          <input type="hidden" name="person_id" value={rahela.id} />
                          <input name="brief" className="field h-8 min-w-0 flex-1 py-0 text-xs sm:w-56" placeholder="Brief for Rahela (who, by when)" aria-label={`Brief for Rahela on "${t.title}"`} />
                          <button className="btn-quiet btn-sm">Send to Rahela</button>
                        </form>
                      ) : (
                        <span className="text-[11px] text-muted">Add Rahela to the team list to hand these off.</span>
                      )
                    ) : (
                      <form action={delegateTo.bind(null, t.id)} className="flex flex-wrap gap-1.5">
                        <select name="person_id" className="field h-8 w-40 py-0 text-xs" aria-label={`Delegate "${t.title}" to`}>
                          {team.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                        <input name="brief" className="field h-8 w-44 py-0 text-xs" placeholder="Brief (optional)" aria-label={`Brief for "${t.title}"`} />
                        <button className="btn-quiet btn-sm">Hand off</button>
                      </form>
                    )}
                    <TaskClear taskId={t.id} title={t.title} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>{team.length ? "No open tasks to hand off." : "Add your team in Settings (name, role, what to send them) so you can delegate."}</Empty>
          )}
        </Section>
        <Section title={`Your team · ${team.length}`} right={<Link href="/settings#team" className="text-xs text-muted hover:text-ink">Edit →</Link>} className="lg:col-span-2">
          {team.length ? (
            <ul className="grid gap-x-6 sm:grid-cols-2">
              {team.map((p) => (
                <li key={p.id} className="row">
                  <span className="grid h-7 w-7 place-items-center rounded-full bg-surface text-xs font-semibold">{p.name[0]}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm">{p.name}</span>
                    <span className="block truncate text-[11px] text-muted">{[p.role, p.businesses?.name, p.strengths].filter(Boolean).join(" · ")}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No team members yet.</Empty>
          )}
        </Section>
      </div>
    </>
  );
}

export default function DelegatePage() {
  return (
    <Suspense fallback={<Loading />}>
      <DelegateContent />
    </Suspense>
  );
}
