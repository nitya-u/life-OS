"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function NavLink({ href, children, className = "" }: { href: string; children: React.ReactNode; className?: string }) {
  const path = usePathname();
  const active = href === "/" ? path === "/" : path === href || path.startsWith(href + "/");
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors ${active ? "bg-hover font-medium text-ink" : "text-muted hover:bg-hover hover:text-ink"} ${className}`}
    >
      {children}
    </Link>
  );
}

export function TabLink({ href, label, icon }: { href: string; label: string; icon: React.ReactNode }) {
  const path = usePathname();
  const active = href === "/" ? path === "/" : path === href || path.startsWith(href + "/");
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={`flex flex-col items-center gap-0.5 py-1.5 text-[10.5px] ${active ? "text-ink" : "text-faint"}`}>
      {icon}
      {label}
    </Link>
  );
}
