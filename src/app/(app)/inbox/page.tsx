import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Loading } from "@/components/Loading";

/** The old Inbox now lives in Tasks ("To sort" and "Replies owed"). Links from ClickUp and email still work. */
async function Redirect({ searchParams }: { searchParams: PageProps<"/inbox">["searchParams"] }) {
  const sp = await searchParams;
  const thread = typeof sp.thread === "string" ? sp.thread : null;
  redirect(thread ? `/tasks?tab=replies#t-${thread}` : "/tasks?tab=sort");
  return null;
}

export default function InboxPage(props: PageProps<"/inbox">) {
  return (
    <Suspense fallback={<Loading />}>
      <Redirect searchParams={props.searchParams} />
    </Suspense>
  );
}
