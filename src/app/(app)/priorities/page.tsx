import { redirect } from "next/navigation";

/** Business priority is the row of business chips at the top of Tasks. Old links (ClickUp, Slack, email, bookmarks) still land in the right place. */
export default function Page() {
  redirect("/tasks");
}
