"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/", label: "Today" },
  { href: "/inbox", label: "Inbox" },
  { href: "/health", label: "Health" },
  { href: "/money", label: "Money" },
];

export function BottomNav() {
  const path = usePathname();
  return (
    <nav className="grid grid-cols-4 border-t border-slate-200 bg-white/95 text-center text-xs dark:border-slate-800 dark:bg-slate-900/95">
      {TABS.map((t) => {
        const active = t.href === "/" ? path === "/" : path.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            className={`py-2.5 font-medium ${active ? "text-sky-600 dark:text-sky-400" : "text-slate-500"}`}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
