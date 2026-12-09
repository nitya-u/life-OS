import { Suspense } from "react";
import { Loading } from "@/components/Loading";
import { PageHeader } from "@/components/ui/Page";
import { AskBar } from "@/components/martha/AskBar";
import { HouseholdSections } from "./household";
import { JournalSections } from "./journal";

// Martha files each part of a free-form entry where it belongs (Nitya, 9 Dec).
const DUMP_LEAD =
  "Journal dump. Sort this out for me: anything I need to do goes into my tasks, money I spent into expenses, anything for Aishu as a note or request for her, food, water, workouts or weight into health. Save the reflective rest as one journal entry in my words. Then tell me in a line or two where each piece went.";

/** Life: Aishu, the house and the journal in one place (was Household + Journal). */
export default function LifePage() {
  return (
    <>
      <PageHeader title="Life" sub="Aishu, the house and your journal." />
      <section className="card mb-4 space-y-2">
        <p className="label">Journal · write or talk, as long as you like</p>
        <AskBar multiline lead={DUMP_LEAD} placeholder="What's on your mind? Martha files each part where it belongs and keeps the rest in your journal." className="rounded-2xl" />
      </section>
      <Suspense fallback={<Loading />}>
        <div className="space-y-6">
          <HouseholdSections />
          <JournalSections />
        </div>
      </Suspense>
    </>
  );
}
