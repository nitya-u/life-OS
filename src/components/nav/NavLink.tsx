"use client";
import { Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

type NavProps = { href: string; children: React.ReactNode; className?: string };
type TabProps = { href: string; label: string; icon: React.ReactNode };

const isActive = (href: string, path: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));
const navCls = (active: boolean, extra: string) =>
  `flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors ${active ? "bg-hover font-medium text-ink" : "text-muted hover:bg-hover hover:text-ink"} ${extra}`;
const tabCls = (active: boolean) => `flex flex-col items-center gap-0.5 py-1.5 text-[10.5px] ${active ? "text-ink" : "text-faint"}`;

// The active state needs the URL, which only exists at request time, so each link
// prerenders plain and lights up once the path streams in.
export function NavLink(p: NavProps) {
  return (
    <Suspense fallback={<Link href={p.href} className={navCls(false, p.className ?? "")}>{p.children}</Link>}>
      <ActiveNavLink {...p} />
    </Suspense>
  );
}

function ActiveNavLink({ href, children, className = "" }: NavProps) {
  const active = isActive(href, usePathname());
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={navCls(active, className)}>
      {children}
    </Link>
  );
}

export function TabLink(p: TabProps) {
  return (
    <Suspense
      fallback={
        <Link href={p.href} className={tabCls(false)}>
          {p.icon}
          {p.label}
        </Link>
      }
    >
      <ActiveTabLink {...p} />
    </Suspense>
  );
}

function ActiveTabLink({ href, label, icon }: TabProps) {
  const active = isActive(href, usePathname());
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={tabCls(active)}>
      {icon}
      {label}
    </Link>
  );
}
