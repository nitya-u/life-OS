import { Logo } from "@/components/Logo";
import { ASSISTANT } from "@/lib/brand";

/**
 * Many sources -> one core -> what you get. Pure SVG + CSS: pulses run along each
 * thread into the core, then out to the three outputs. Two drawings, one per layout,
 * so the curves stay clean on a phone and on a wide screen.
 */

const SOURCES = [
  { label: "Email", count: "43" },
  { label: "Calendar", count: "6" },
  { label: "Slack", count: "18" },
  { label: "ClickUp", count: "27" },
  { label: "Whoop", count: "1" },
  { label: "Bank", count: "9" },
  { label: "Invoices", count: "5" },
  { label: "Renewals", count: "4" },
];
const OUTPUTS = ["Today", "Tasks", "Drafts"];

function Source({ label, count }: { label: string; count: string }) {
  return (
    <span className="flex h-10 w-full items-center justify-between gap-2 rounded-full bg-[#161616] pr-1.5 pl-4 text-sm text-white/85 ring-1 ring-white/12">
      {label}
      <span className="grid h-7 min-w-7 place-items-center rounded-full bg-[#ff6b5a]/15 px-1.5 text-xs font-semibold text-[#ff8a7a] tabular-nums">{count}</span>
    </span>
  );
}

function Output({ label }: { label: string }) {
  return (
    <span className="flex h-10 w-full items-center justify-between gap-2 rounded-full bg-[#4fd1c5]/10 pr-1.5 pl-4 text-sm font-medium text-[#8fe6dc] ring-1 ring-[#4fd1c5]/35">
      {label}
      <span className="grid size-7 place-items-center rounded-full bg-[#4fd1c5]/20">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="#8fe6dc" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </span>
    </span>
  );
}

function Core({ size }: { size: number }) {
  return (
    <span
      className="core grid place-items-center rounded-[30%] bg-[#f3efe7] text-black"
      style={{ width: size, height: size }}
    >
      <Logo size={size * 0.42} />
    </span>
  );
}

// ---- Wide layout: sources left, core centre, outputs right. viewBox 1000 x 520 ----
const W_SRC_X = 190;
const W_CORE = { x: 500, y: 260 };
const W_OUT_X = 810; // outputs are 19% wide, flush right
const wSrcY = SOURCES.map((_, i) => 40 + (i * 440) / (SOURCES.length - 1));
const wOutY = [150, 260, 370];

// ---- Phone layout: sources top (2 x 4), core middle, outputs bottom. viewBox 360 x 660 ----
const P_COLS = [92, 268];
const pSrc = SOURCES.map((_, i) => ({ x: P_COLS[i % 2], y: 24 + Math.floor(i / 2) * 52 }));
const P_CORE = { x: 180, y: 350 };
const P_OUT_Y = 612;
const pOutX = [62, 180, 298];

export function FlowDiagram() {
  return (
    <div className="flow-diagram" role="img" aria-label={`Email, calendar, Slack, ClickUp, Whoop, bank, invoices and renewals all flow to ${ASSISTANT}, who turns them into Today, Tasks and Drafts.`}>
      {/* Wide */}
      <div className="relative hidden aspect-[1000/520] w-full min-[1024px]:block">
        <svg viewBox="0 0 1000 520" className="absolute inset-0 h-full w-full" fill="none" aria-hidden="true">
          {wSrcY.map((y, i) => {
            const d = `M${W_SRC_X} ${y} C ${W_SRC_X + 170} ${y}, ${W_CORE.x - 150} ${W_CORE.y}, ${W_CORE.x - 60} ${W_CORE.y}`;
            return <Thread key={i} d={d} i={i} />;
          })}
          {wOutY.map((y, i) => {
            const d = `M${W_CORE.x + 60} ${W_CORE.y} C ${W_CORE.x + 150} ${W_CORE.y}, ${W_OUT_X - 150} ${y}, ${W_OUT_X} ${y}`;
            return <Thread key={`o${i}`} d={d} i={i + SOURCES.length} out />;
          })}
        </svg>
        {SOURCES.map((s, i) => (
          <div key={s.label} className="absolute left-0 w-[19%] -translate-y-1/2" style={{ top: `${(wSrcY[i] / 520) * 100}%` }}>
            <Source {...s} />
          </div>
        ))}
        <div className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: "50%", top: "50%" }}>
          <Core size={128} />
        </div>
        {OUTPUTS.map((o, i) => (
          <div key={o} className="absolute right-0 w-[19%] -translate-y-1/2" style={{ top: `${(wOutY[i] / 520) * 100}%` }}>
            <Output label={o} />
          </div>
        ))}
      </div>

      {/* Phone */}
      <div className="relative mx-auto aspect-[360/660] w-full max-w-[420px] min-[1024px]:hidden">
        <svg viewBox="0 0 360 660" className="absolute inset-0 h-full w-full" fill="none" aria-hidden="true">
          {pSrc.map((p, i) => {
            const d = `M${p.x} ${p.y + 18} C ${p.x} ${p.y + 160}, ${P_CORE.x} ${P_CORE.y - 160}, ${P_CORE.x} ${P_CORE.y - 50}`;
            return <Thread key={i} d={d} i={i} />;
          })}
          {pOutX.map((x, i) => {
            const d = `M${P_CORE.x} ${P_CORE.y + 50} C ${P_CORE.x} ${P_CORE.y + 150}, ${x} ${P_OUT_Y - 130}, ${x} ${P_OUT_Y - 20}`;
            return <Thread key={`o${i}`} d={d} i={i + SOURCES.length} out />;
          })}
        </svg>
        {SOURCES.map((s, i) => (
          <div key={s.label} className="absolute w-[46%] -translate-x-1/2 -translate-y-1/2" style={{ left: `${(pSrc[i].x / 360) * 100}%`, top: `${(pSrc[i].y / 660) * 100}%` }}>
            <Source {...s} />
          </div>
        ))}
        <div className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: "50%", top: `${(P_CORE.y / 660) * 100}%` }}>
          <Core size={96} />
        </div>
        {OUTPUTS.map((o, i) => (
          <div key={o} className="absolute w-[31%] -translate-x-1/2 -translate-y-1/2" style={{ left: `${(pOutX[i] / 360) * 100}%`, top: `${(P_OUT_Y / 660) * 100}%` }}>
            <Output label={o} />
          </div>
        ))}
      </div>
    </div>
  );
}

function Thread({ d, i, out = false }: { d: string; i: number; out?: boolean }) {
  return (
    <g>
      <path d={d} stroke="rgba(255,255,255,0.12)" strokeWidth="1.5" />
      <path
        d={d}
        pathLength={100}
        className={out ? "pulse pulse-out" : "pulse"}
        stroke={out ? "#4fd1c5" : "#ffb35c"}
        strokeWidth="2.5"
        strokeLinecap="round"
        style={{ "--i": i } as React.CSSProperties}
      />
    </g>
  );
}
