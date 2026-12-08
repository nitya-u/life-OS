import { Suspense } from "react";
import { Logo } from "@/components/Logo";
import { Icon } from "@/components/ui/icons";
import { serverClient } from "@/lib/supabase/server";
import { NavLink } from "./NavLink";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { CallMartha } from "@/components/martha/CallDock";

const statusColor = (s: string | null) => (s === "red" ? "var(--bad)" : s === "amber" ? "var(--warn)" : s === "green" ? "var(--good)" : "var(--faint)");

async function BusinessLinks() {
  const db = await serverClient();
  const { data } = await db
    .from("businesses")
    .select("slug, name, status")
    .eq("active", true)
    .neq("slug", "personal")
    .order("priority", { ascending: true, nullsFirst: false })
    .order("name");
  return (
    <>
      {(data ?? []).map((b) => (
        <NavLink key={b.slug} href={`/b/${b.slug}`}>
          <span className="dot" style={{ background: statusColor(b.status) }} />
          <span className="truncate">{b.name}</span>
        </NavLink>
      ))}
      <NavLink href="/priorities">
        <Icon.arrow size={14} /> <span className="text-xs">Priorities and scenarios</span>
      </NavLink>
    </>
  );
}

const MAIN = [
  { href: "/", label: "Home", icon: Icon.home },
  { href: "/today", label: "Today", icon: Icon.today },
  { href: "/week", label: "Week plan", icon: Icon.week },
  { href: "/goals", label: "Goals", icon: Icon.goals },
  { href: "/delegate", label: "Delegate", icon: Icon.delegate },
  { href: "/tasks", label: "Tasks", icon: Icon.inbox },
];
const LIFE = [
  { href: "/health", label: "Health", icon: Icon.health },
  { href: "/money", label: "Money", icon: Icon.money },
  { href: "/household", label: "Household", icon: Icon.home2 },
  { href: "/journal", label: "Journal", icon: Icon.journal },
  { href: "/martha", label: "What Martha knows", icon: Icon.brain },
  { href: "/vault", label: "Documents", icon: Icon.lock },
];

export function Sidebar() {
  return (
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-5 overflow-y-auto border-r border-line bg-surface px-3 pb-4 pt-[max(1rem,env(safe-area-inset-top))] lg:flex">
      <div className="flex items-center gap-2 px-2">
        <Logo size={18} />
        <span className="text-sm font-semibold">Haven</span>
      </div>
      <OpenMartha className="mx-1 flex items-center gap-2 rounded-lg border border-line bg-raised px-3 py-2 text-left text-sm text-muted hover:text-ink">
        <Icon.spark size={15} /> Ask Martha…
      </OpenMartha>
      <CallMartha className="mx-1 -mt-3 flex items-center gap-2 rounded-lg border border-line bg-raised px-3 py-2 text-left text-sm text-muted hover:text-ink">
        <Icon.mic size={15} /> Call Martha
      </CallMartha>
      <nav className="space-y-0.5" aria-label="Main">
        {MAIN.map((n) => (
          <NavLink key={n.href} href={n.href}>
            <n.icon size={16} /> {n.label}
          </NavLink>
        ))}
      </nav>
      <div>
        <p className="label px-2 pb-1">Businesses</p>
        <nav className="space-y-0.5" aria-label="Businesses">
          <Suspense fallback={<div className="h-24" />}>
            <BusinessLinks />
          </Suspense>
        </nav>
      </div>
      <div>
        <p className="label px-2 pb-1">Life</p>
        <nav className="space-y-0.5" aria-label="Life">
          {LIFE.map((n) => (
            <NavLink key={n.href} href={n.href}>
              <n.icon size={16} /> {n.label}
            </NavLink>
          ))}
        </nav>
      </div>
      <div className="mt-auto">
        <NavLink href="/settings">
          <Icon.settings size={16} /> Settings
        </NavLink>
      </div>
    </aside>
  );
}
