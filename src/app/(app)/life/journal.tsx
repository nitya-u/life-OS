import { Section, Empty } from "@/components/ui/Page";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { db } from "@/lib/life/data";
import { daysAgoISO, fmtDay, fmtTime } from "@/lib/time";

const MOODS = ["😞", "😕", "😐", "🙂", "😄"];

/** Recent journal entries and quick notes, for the Life page. Writing happens in the dump box (Nitya, 9 Dec: conversational). */
export async function JournalSections() {
  const d = await db();
  const [{ data: entries }, { data: notes }] = await Promise.all([
    d.from("journal_entries").select("id, written_at, body, mood").gte("written_at", daysAgoISO(7)).order("written_at", { ascending: false }),
    d.from("quick_notes").select("id, body, created_at, businesses(name)").order("created_at", { ascending: false }).limit(15),
  ]);
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      <Section title="Journal this week" right={<OpenMartha className="text-xs text-muted hover:text-ink" send prompt="Ask me one good question to journal on tonight, based on my day.">Ask me a question</OpenMartha>}>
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
          <Empty>No entries this week. Write or talk above; the reflective parts land here and in Notion.</Empty>
        )}
      </Section>
      <Section title="Quick notes">
        {notes?.length ? (
          <ul>
            {notes.map((n) => (
              <li key={n.id} className="row items-start text-sm">
                <span className="min-w-0 flex-1">
                  {n.body}
                  <span className="block text-[11px] text-muted">{[(n.businesses as unknown as { name: string } | null)?.name, fmtDay(n.created_at)].filter(Boolean).join(" · ")}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Ideas and thoughts from calls show up here.</Empty>
        )}
      </Section>
    </div>
  );
}
