"use client";
import { useState } from "react";

type Tab = { key: string; label: string; count: number; color: string; hint: string; panel: React.ReactNode };

/** Today / This week / Long run as tabs, so the ranked list stays one card tall. */
export function HorizonTabs({ tabs, initial }: { tabs: Tab[]; initial: string }) {
  const [on, setOn] = useState(initial);
  const cur = tabs.find((t) => t.key === on) ?? tabs[0];
  return (
    <div>
      <div role="tablist" className="mb-2 flex items-center gap-1 rounded-lg bg-surface p-0.5">
        {tabs.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={t.key === cur.key}
            onClick={() => setOn(t.key)}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors ${t.key === cur.key ? "bg-hover text-ink shadow-sm" : "text-muted hover:text-ink"}`}
          >
            <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: t.color }} />
            {t.label}
            <span className="tabular-nums text-faint">{t.count}</span>
          </button>
        ))}
      </div>
      <p className="mb-1 text-[11px] text-faint">{cur.hint}</p>
      <div role="tabpanel">{cur.panel}</div>
    </div>
  );
}
