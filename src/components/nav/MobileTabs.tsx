import Link from "next/link";
import { Icon } from "@/components/ui/icons";
import { TabLink } from "./NavLink";
import { OpenMartha } from "@/components/martha/OpenMartha";

/** Phone navigation: highlights, today, quick capture, Martha, and everything else. */
export function MobileTabs() {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-bg/95 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] backdrop-blur lg:hidden" aria-label="Tabs">
      <TabLink href="/" label="Home" icon={<Icon.home size={20} />} />
      <TabLink href="/today" label="Today" icon={<Icon.today size={20} />} />
      <Link href="/capture" aria-label="Quick add" className="grid place-items-center">
        <span className="-mt-3 grid h-11 w-11 place-items-center rounded-full bg-ink text-bg shadow-lg">
          <Icon.plus size={22} />
        </span>
      </Link>
      <OpenMartha className="flex flex-col items-center gap-0.5 py-1.5 text-[10.5px] text-faint">
        <Icon.mic size={20} />
        Martha
      </OpenMartha>
      <TabLink href="/more" label="More" icon={<Icon.more size={20} />} />
    </nav>
  );
}
