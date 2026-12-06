import { Suspense } from "react";
import { Loading } from "@/components/Loading";
import { PageHeader, Section, Empty } from "@/components/ui/Page";
import { Submit } from "@/components/ui/Submit";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { db } from "@/lib/life/data";
import { daysAgoISO, fmtDay, fmtTime } from "@/lib/time";
import { captureJournal, captureNote } from "../life-actions";

const MOODS = ["😞", "😕", "😐", "🙂", "😄"];

async function JournalContent() {
  const d = await db();
  const [{ data: entries }, { data: notes }] = await Promise.all([
    d.from("journal_entries").select("id, written_at, body, mood").gte("written_at", daysAgoISO(7)).order("written_at", { ascending: false }),
    d.from("quick_notes").select("id, body, created_at, businesses(name)").order("created_at", { ascending: false }).limit(15),
  ]);
  return (
    <>
      <PageHeader
        title="Journal"
        sub="Today's entry, quickly. Your full journal lives in Notion."
        right={
          <OpenMartha className="btn-quiet" send prompt="Ask me one good question to journal on tonight, based on my day.">
            Ask me a question
          </OpenMartha>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="space-y-4">
          <Section title="Today">
            <form action={captureJournal} className="grid gap-2">
              <textarea name="body" required rows={5} placeholder="How was today? What's on your mind?" className="field" />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <fieldset className="flex gap-1">
                  <legend className="sr-only">Mood</legend>
                  {MOODS.map((m, i) => (
                    <label key={i} className="cursor-pointer">
                      <input type="radio" name="mood" value={i + 1} className="peer sr-only" />
                      <span className="grid h-9 w-9 place-items-center rounded-lg border border-line text-lg peer-checked:border-ink peer-checked:bg-hover" aria-label={`Mood ${i + 1}`}>
                        {m}
                      </span>
                    </label>
                  ))}
                </fieldset>
                <Submit>Save</Submit>
              </div>
            </form>
          </Section>
          <Section title="This week">
            {entries?.length ? (
              <ul className="space-y-4">
                {entries.map((e) => (
                  <li key={e.id}>
                    <p className="text-[11px] text-muted">
                      {fmtDay(e.written_at)} · {fmtTime(e.written_at)} {e.mood ? MOODS[e.mood - 1] : ""}
                    </p>
                    <p className="mt-0.5 whitespace-pre-wrap text-sm">{e.body}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>No entries this week.</Empty>
            )}
          </Section>
        </div>
        <Section title="Quick notes">
          <form action={captureNote} className="flex gap-2">
            <input name="body" required placeholder="A thought, an idea from a call…" className="field flex-1" aria-label="Note" />
            <Submit className="btn-quiet">Add</Submit>
          </form>
          <ul className="mt-3">
            {(notes ?? []).map((n) => (
              <li key={n.id} className="row items-start text-sm">
                <span className="min-w-0 flex-1">
                  {n.body}
                  <span className="block text-[11px] text-muted">{[(n.businesses as unknown as { name: string } | null)?.name, fmtDay(n.created_at)].filter(Boolean).join(" · ")}</span>
                </span>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </>
  );
}

export default function JournalPage() {
  return (
    <Suspense fallback={<Loading />}>
      <JournalContent />
    </Suspense>
  );
}
