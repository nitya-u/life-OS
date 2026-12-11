import { Logo } from "@/components/Logo";
import { Icon } from "@/components/ui/icons";
import { NavLink } from "./NavLink";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { CallMartha } from "@/components/martha/CallDock";

// Eight places (Nitya, 9 Dec): Today, Week plan, Delegate, Priorities and the business pages live inside Tasks;
// Household and Journal are one Life page.
const MAIN = [
  { href: "/", label: "Home", icon: Icon.home },
  { href: "/tasks", label: "Tasks", icon: Icon.inbox },
  { href: "/calendar", label: "Calendar", icon: Icon.calendar },
  { href: "/health", label: "Health", icon: Icon.health },
  { href: "/money", label: "Money", icon: Icon.money },
  { href: "/life", label: "Life", icon: Icon.home2 },
  { href: "/goals", label: "Goals", icon: Icon.goals },
];
const LESS = [
  { href: "/martha", label: "What Martha knows", icon: Icon.brain },
  { href: "/vault", label: "Documents", icon: Icon.lock },
];

export function Sidebar() {
  return (
    <aside data-web-chrome className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-5 overflow-y-auto border-r border-line bg-surface px-3 pb-4 pt-[max(1rem,env(safe-area-inset-top))] lg:flex">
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
        <p className="label px-2 pb-1">Less often</p>
        <nav className="space-y-0.5" aria-label="Less often">
          {LESS.map((n) => (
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
