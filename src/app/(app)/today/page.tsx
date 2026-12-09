import { redirect } from "next/navigation";

/** Today now lives in Tasks (the Day calendar beside your list; the Today view on the phone). Old links (ClickUp, Slack, email, bookmarks) still land in the right place. */
export default function Page() {
  redirect("/tasks");
}
