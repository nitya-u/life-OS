import { redirect } from "next/navigation";

/** Quick add is a message to Martha now (Nitya, 9 Dec: no forms). Old links (ClickUp, Slack, email, bookmarks) still land in the right place. */
export default function Page() {
  redirect("/tasks?martha=1");
}
