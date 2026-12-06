import { Suspense } from "react";
import { Loading } from "@/components/Loading";
import { PageHeader, Section, Empty } from "@/components/ui/Page";
import { Submit } from "@/components/ui/Submit";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { db } from "@/lib/life/data";
import { fmtDay } from "@/lib/time";
import { deleteNote, editNote, teachMartha, toggleNote } from "../life-actions";

const KINDS: [string, string, string][] = [
  ["meaning", "What you really mean", "When I say \"let's revisit next quarter\" on a call, it means no."],
  ["habit", "Your habits", "I do my best thinking before 11am; I train at 7am on weekdays."],
  ["preference", "How you like things done", "Keep replies to clients short; never book calls on Friday afternoons."],
  ["person", "People", "Rahela handles vendor quotes and travel; send her anything with an invoice."],
  ["context", "What's going on now", "Investor meetings all next week."],
  ["pattern", "Patterns Martha noticed", ""],
  ["goal", "Goals", ""],
];

type Note = { id: string; kind: string; body: string; example: string | null; source: string; active: boolean; valid_until: string | null; created_at: string; people: { name: string } | null; businesses: { name: string } | null };

async function MarthaContent() {
  const d = await db();
  const { data } = await d.from("martha_notes").select("id, kind, body, example, source, active, valid_until, created_at, people(name), businesses(name)").order("created_at", { ascending: false }).limit(300);
  const notes = (data ?? []) as unknown as Note[];

  return (
    <>
      <PageHeader
        title="What Martha knows"
        sub="Everything Martha has learned about how you work. Teach her, correct her, or switch things off."
        right={
          <OpenMartha className="btn" mode="teach" send prompt="I want to teach you a few things about how I work.">
            Teach by talking
          </OpenMartha>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Section title="Teach Martha">
          <form action={teachMartha} className="grid gap-2">
            <select name="kind" className="field" aria-label="Kind">
              {KINDS.filter(([k]) => k !== "pattern").map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            <textarea name="body" required rows={3} placeholder='e.g. When I tell a client "let me check with the team", I mean no, but politely.' className="field" />
            <input name="example" placeholder="An example of what you say (optional)" className="field" />
            <div className="flex items-center gap-2">
              <label htmlFor="valid_until" className="text-xs text-muted">
                Only until
              </label>
              <input id="valid_until" name="valid_until" type="date" className="field w-auto" />
            </div>
            <Submit>Teach</Submit>
          </form>
          <div className="mt-4 space-y-2 text-xs text-muted">
            {KINDS.filter(([, , ex]) => ex).map(([k, label, ex]) => (
              <p key={k}>
                <span className="text-ink">{label}:</span> {ex}
              </p>
            ))}
          </div>
        </Section>
        <div className="space-y-4">
          {KINDS.map(([k, label]) => {
            const list = notes.filter((n) => n.kind === k);
            if (!list.length) return null;
            return (
              <Section key={k} title={`${label} · ${list.length}`}>
                <ul>
                  {list.map((n) => (
                    <li key={n.id} className={`row items-start ${n.active ? "" : "opacity-50"}`}>
                      <details className="min-w-0 flex-1">
                        <summary className="cursor-pointer list-none text-sm">
                          {n.body}
                          <span className="block text-[11px] text-muted">
                            {[n.source === "observed" ? "Martha noticed" : n.source === "onboarding" ? "From goal discovery" : "You taught", n.people?.name, n.businesses?.name, n.example ? `"${n.example}"` : null, n.valid_until ? `until ${fmtDay(n.valid_until)}` : null, fmtDay(n.created_at)].filter(Boolean).join(" · ")}
                          </span>
                        </summary>
                        <form action={editNote.bind(null, n.id)} className="mt-2 flex gap-2">
                          <input name="body" defaultValue={n.body} className="field flex-1" aria-label="Edit note" />
                          <Submit className="btn-quiet btn-sm">Save</Submit>
                        </form>
                      </details>
                      <form action={toggleNote.bind(null, n.id, !n.active)}>
                        <button className="btn-quiet btn-sm">{n.active ? "Off" : "On"}</button>
                      </form>
                      <form action={deleteNote.bind(null, n.id)}>
                        <button aria-label="Delete" className="btn-quiet btn-sm">
                          ✕
                        </button>
                      </form>
                    </li>
                  ))}
                </ul>
              </Section>
            );
          })}
          {!notes.length && (
            <section className="card">
              <Empty>Martha hasn&apos;t learned anything yet. Teach her a few things, and she&apos;ll add what she notices from your weeks.</Empty>
            </section>
          )}
        </div>
      </div>
    </>
  );
}

export default function MarthaPage() {
  return (
    <Suspense fallback={<Loading />}>
      <MarthaContent />
    </Suspense>
  );
}
