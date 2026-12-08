import { redirect } from "next/navigation";

/** The old Inbox now lives in Tasks ("To sort" and "Replies owed"). Links from ClickUp and email still work. */
export default async function InboxPage({ searchParams }: PageProps<"/inbox">) {
  const sp = await searchParams;
  const thread = typeof sp.thread === "string" ? sp.thread : null;
  redirect(thread ? `/tasks?tab=replies#t-${thread}` : "/tasks?tab=sort");
}
