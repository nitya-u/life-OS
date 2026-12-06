import { Suspense } from "react";
import { Logo } from "@/components/Logo";
import { MarthaPanel } from "@/components/martha/MarthaPanel";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { Icon } from "@/components/ui/icons";
import { signOut } from "./actions";

const SUGGESTIONS = ["Ask Nitya to book the plumber this week", "I spent 2,400 on groceries", "When does the home insurance renew?", "How much have we spent this month?"];

/** The partner app: Nitya's wife's own view of Haven. Household only. */
export default function PartnerLayout({ children }: LayoutProps<"/p">) {
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-bg/90 px-4 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] backdrop-blur">
        <span className="flex items-center gap-2 text-sm font-semibold">
          <Logo size={17} /> Haven
        </span>
        <form action={signOut}>
          <button className="text-xs text-muted hover:text-ink">Sign out</button>
        </form>
      </header>
      <main className="mx-auto w-full max-w-3xl px-4 pb-28 pt-5">{children}</main>
      <div className="fixed inset-x-0 bottom-0 z-30 flex justify-center pb-[max(1rem,env(safe-area-inset-bottom))]">
        <OpenMartha className="btn shadow-lg">
          <Icon.mic size={16} /> Talk to Martha
        </OpenMartha>
      </div>
      <Suspense fallback={null}>
        <MarthaPanel endpoint="/api/partner/chat" suggestions={SUGGESTIONS} />
      </Suspense>
    </div>
  );
}
