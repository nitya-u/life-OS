import { redirect } from "next/navigation";

/** The week plan is the Week view of the calendar in Tasks. Old links (ClickUp, Slack, email, bookmarks) still land in the right place. */
export default function Page() {
  redirect("/tasks?cal=week");
}
