import { redirect } from "next/navigation";

/** Journal is part of the Life page now. Old links still land in the right place. */
export default function Page() {
  redirect("/life");
}
