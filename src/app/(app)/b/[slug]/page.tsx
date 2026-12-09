import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Loading } from "@/components/Loading";

/** A business page is now Tasks filtered to that business. Old links (ClickUp, Slack, email, bookmarks) still land in the right place. */
async function Redirect({ params }: { params: PageProps<"/b/[slug]">["params"] }) {
  const p = await params;
  redirect(`/tasks?biz=${encodeURIComponent(p.slug)}`);
  return null;
}

export default function Page(props: PageProps<"/b/[slug]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Redirect params={props.params} />
    </Suspense>
  );
}
