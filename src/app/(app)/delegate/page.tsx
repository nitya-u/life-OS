import { redirect } from "next/navigation";

/** Delegate is now the With the team tab in Tasks, with Martha's hand-off suggestions on top. Old links (ClickUp, Slack, email, bookmarks) still land in the right place. */
export default function Page() {
  redirect("/tasks?tab=team");
}
