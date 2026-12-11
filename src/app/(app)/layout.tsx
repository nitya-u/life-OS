import { Suspense } from "react";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { Sidebar } from "@/components/nav/Sidebar";
import { MobileTabs } from "@/components/nav/MobileTabs";
import { MarthaPanel } from "@/components/martha/MarthaPanel";
import { CallDock } from "@/components/martha/CallDock";
import { Icon } from "@/components/ui/icons";
import { AutoRefresh } from "@/components/AutoRefresh";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-dvh pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <Sidebar />
      <div className="min-w-0 flex-1">
        <header data-web-chrome className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-bg/90 px-4 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] backdrop-blur lg:hidden">
          <Link href="/" className="flex items-center gap-2 text-sm font-semibold">
            <Logo size={17} /> Haven
          </Link>
          <Link href="/more" aria-label="More: Home, Goals, Documents, Settings" className="text-muted">
            <Icon.more size={20} />
          </Link>
        </header>
        <main className="mx-auto w-full max-w-6xl has-[.wide-page]:lg:max-w-[min(100%,2200px)] px-4 pb-28 pt-5 md:px-8 lg:pb-12 lg:pt-8">{children}</main>
      </div>
      <MobileTabs />
      <AutoRefresh />
      <Suspense fallback={null}>
        <MarthaPanel />
        <CallDock />
      </Suspense>
    </div>
  );
}
