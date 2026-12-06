import { Logo } from "@/components/Logo";
import Link from "next/link";
import { BottomNav } from "@/components/BottomNav";
import { ChatBar } from "@/components/ChatBar";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col">
      <header className="flex items-center justify-between px-4 pt-4">
        <span className="flex items-center gap-2 text-sm font-semibold tracking-wide text-slate-500">
          <Logo size={18} className="text-slate-900 dark:text-slate-100" />
          LIFE OS
        </span>
        <Link href="/settings" className="text-sm text-slate-500">
          Settings
        </Link>
      </header>
      <main className="flex-1 space-y-4 px-4 py-4">{children}</main>
      <div className="sticky bottom-0">
        <ChatBar />
        <BottomNav />
      </div>
    </div>
  );
}
