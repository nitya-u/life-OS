import { Suspense } from "react";
import { Loading } from "@/components/Loading";
import { currentOwner } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { trainingProgress, trainingState } from "@/lib/health/training";
import { TrainingMode } from "@/components/health/TrainingMode";
import { TrainingProgress } from "@/components/health/TrainingProgress";

async function Content() {
  if (!(await currentOwner())) return null;
  const [state, progress, { data: recent }] = await Promise.all([
    trainingState(),
    trainingProgress(8),
    adminClient().from("training_sessions").select("id, started_at, title, summary").eq("status", "done").order("started_at", { ascending: false }).limit(6),
  ]);
  return (
    <>
      <TrainingMode initial={state} />
      {!state.session && <TrainingProgress progress={progress} recent={recent ?? []} />}
    </>
  );
}

export default function TrainPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Content />
    </Suspense>
  );
}
