import Link from "next/link";
import { PageHeader } from "@/components/ui/Page";
import { Icon } from "@/components/ui/icons";

// The phone carries only Tasks, Health, Money and Life (Nitya, 9 Dec). Everything else is one tap away here.
const GROUPS: { title: string; items: { href: string; label: string; sub: string; icon: keyof typeof Icon }[] }[] = [
  {
    title: "",
    items: [
      { href: "/", label: "Home", sub: "The full dashboard", icon: "home" },
      { href: "/goals", label: "Goals", sub: "Compass, areas and quests", icon: "goals" },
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
