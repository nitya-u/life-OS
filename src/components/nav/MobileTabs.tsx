import { Icon } from "@/components/ui/icons";
import { Logo } from "@/components/Logo";
import { TabLink } from "./NavLink";
import { OpenMartha } from "@/components/martha/OpenMartha";

/**
 * Phone navigation (Nitya, 9 Dec): only what he needs on the move. Tasks, Health, Money and Life,
 * with the Haven mark in the middle opening Martha, so anything else is one message away.
 */
export function MobileTabs() {
  return (
    <nav data-web-chrome className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-bg/95 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] backdrop-blur lg:hidden" aria-label="Tabs">
      <TabLink href="/tasks" label="Tasks" icon={<Icon.check size={20} />} />
      <TabLink href="/health" label="Health" icon={<Icon.heart size={20} />} />
      <OpenMartha className="grid place-items-center" aria-label="Ask Martha">
        <span className="-mt-4 grid h-14 w-14 place-items-center rounded-full border border-line bg-ink text-bg shadow-lg">
          <Logo size={26} />
        </span>
      </OpenMartha>
      <TabLink href="/money" label="Money" icon={<Icon.money size={20} />} />
      <TabLink href="/life" label="Life" icon={<Icon.home2 size={20} />} />
    </nav>
  );
}
