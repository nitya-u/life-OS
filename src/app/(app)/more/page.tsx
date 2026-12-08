import Link from "next/link";
import { PageHeader } from "@/components/ui/Page";
import { Icon } from "@/components/ui/icons";

const GROUPS: { title: string; items: { href: string; label: string; sub: string; icon: keyof typeof Icon }[] }[] = [
  {
    title: "Plan",
    items: [
      { href: "/week", label: "Week plan", sub: "Martha's draft and your calendar", icon: "week" },
      { href: "/goals", label: "Goals", sub: "Compass, areas and quests", icon: "goals" },
      { href: "/delegate", label: "Delegate", sub: "What to hand off, and to whom", icon: "delegate" },
      { href: "/priorities", label: "Priorities", sub: "Rank businesses, explain changes", icon: "building" },
      { href: "/tasks", label: "Tasks", sub: "ClickUp, email and Slack in one list", icon: "inbox" },
    ],
  },
  {
    title: "Life",
    items: [
      { href: "/health", label: "Health", sub: "Recovery, food and workouts", icon: "health" },
      { href: "/money", label: "Money", sub: "Personal and household", icon: "money" },
      { href: "/household", label: "Household", sub: "Shared records and requests", icon: "home2" },
      { href: "/journal", label: "Journal", sub: "Today's entry and notes", icon: "journal" },
      { href: "/call-me", label: "Call me", sub: "Martha rings your phone", icon: "mic" },
      { href: "/martha", label: "What Martha knows", sub: "Teach her your habits", icon: "brain" },
      { href: "/vault", label: "Documents", sub: "ID documents, kept in Notion", icon: "lock" },
    ],
  },
  { title: "", items: [{ href: "/settings", label: "Settings", sub: "Accounts, connections, theme", icon: "settings" }] },
];

export default function MorePage() {
  return (
    <>
      <PageHeader title="More" />
      <div className="space-y-5">
        {GROUPS.map((g, i) => (
          <section key={i}>
            {g.title && <h2 className="label mb-2">{g.title}</h2>}
            <ul className="card divide-y divide-line">
              {g.items.map((it) => {
                const I = Icon[it.icon];
                return (
                  <li key={it.href}>
                    <Link href={it.href} className="flex items-center gap-3 px-4 py-3 hover:bg-hover">
                      <I size={18} />
                      <span className="flex-1">
                        <span className="block text-sm">{it.label}</span>
                        <span className="block text-xs text-muted">{it.sub}</span>
                      </span>
                      <Icon.arrow size={14} />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
