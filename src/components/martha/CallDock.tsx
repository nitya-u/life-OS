"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useMarthaCall } from "./useMarthaCall";

/** Starts a live call with Martha from anywhere (the "martha:call" event). */
export function callMartha() {
  window.dispatchEvent(new Event("martha:call"));
}

function useClock(since: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!since) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [since]);
  if (!since) return "";
  const s = Math.max(0, Math.floor((now - since) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The breathing circle: grows and glows while Martha talks, slow pulse while she listens. */
function Orb({ speaking, connecting, size }: { speaking: boolean; connecting: boolean; size: string }) {
  return (
    <div className={`relative grid place-items-center ${size}`}>
      <span className={`absolute inset-0 rounded-full bg-accent/20 ${speaking ? "animate-ping" : connecting ? "animate-pulse" : ""}`} style={{ animationDuration: speaking ? "1.4s" : undefined }} />
      <span className={`absolute inset-[12%] rounded-full bg-accent/30 transition-transform duration-500 ${speaking ? "scale-110" : "scale-100"}`} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/icon-192.png" alt="" className={`relative h-[46%] w-[46%] rounded-full shadow-xl transition-transform duration-300 ${speaking ? "scale-105" : ""}`} />
    </div>
  );
}

const Mic = ({ off }: { off: boolean }) => (
  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    {off && <path d="M4 4l16 16" />}
  </svg>
);
const Phone = () => (
  <svg viewBox="0 0 24 24" className="h-6 w-6 rotate-[135deg]" fill="currentColor" aria-hidden>
    <path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" />
  </svg>
);
const Chevron = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
    <path d="M6 9l6 6 6-6" />
  </svg>
);

/**
 * The live call with Martha. Lives in the app layout, so the call keeps going while you
 * move between pages, and the page refreshes after Martha does something.
 * Phone: a full-screen call screen (can be shrunk to a pill to watch the app).
 * Desktop: a panel on the right, the rest of Haven stays usable.
 */
export function CallDock() {
  const router = useRouter();
  const call = useMarthaCall(() => router.refresh());
  const { start, state } = call;
  const [small, setSmall] = useState(false);
  const clock = useClock(call.since);

  useEffect(() => {
    const go = () => {
      setSmall(false);
      void start();
    };
    window.addEventListener("martha:call", go);
    return () => window.removeEventListener("martha:call", go);
  }, [start]);

  if (state === "idle") return null;

  const status =
    state === "connecting" ? "Calling Martha…" : state === "error" ? "Call didn't connect" : call.muted ? "You're muted" : call.speaking ? "Martha is talking" : "Martha is listening";

  if (small) {
    return (
      <button
        onClick={() => setSmall(false)}
        className="fixed bottom-[max(5.5rem,calc(env(safe-area-inset-bottom)+4.5rem))] left-1/2 z-50 flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-line bg-raised px-4 py-2 text-sm shadow-lg lg:bottom-6"
      >
        <span className={`h-2.5 w-2.5 rounded-full ${state === "error" ? "bg-bad" : call.speaking ? "animate-pulse bg-good" : "bg-good"}`} />
        {status}
        {clock && <span className="tabular-nums text-muted">{clock}</span>}
      </button>
    );
  }

  const controls = (big: boolean) => (
    <div className={`flex items-center justify-center ${big ? "gap-10" : "gap-6"}`}>
      {state === "live" && (
        <button onClick={call.toggleMute} className="flex flex-col items-center gap-1.5 text-xs text-muted" aria-pressed={call.muted}>
          <span className={`grid place-items-center rounded-full ${big ? "h-16 w-16" : "h-12 w-12"} ${call.muted ? "bg-ink text-bg" : "border border-line bg-surface text-ink"}`}>
            <Mic off={call.muted} />
          </span>
          {call.muted ? "Unmute" : "Mute"}
        </button>
      )}
      <button onClick={call.hangUp} className="flex flex-col items-center gap-1.5 text-xs text-muted">
        <span className={`grid place-items-center rounded-full bg-bad text-white ${big ? "h-16 w-16" : "h-12 w-12"}`}>
          {state === "error" ? <span className="text-xl leading-none">×</span> : <Phone />}
        </span>
        {state === "error" ? "Close" : "End"}
      </button>
    </div>
  );

  const body = (big: boolean) => (
    <>
      <div className="flex flex-1 flex-col items-center justify-center gap-6 px-6 text-center">
        <Orb speaking={call.speaking} connecting={state === "connecting"} size={big ? "h-56 w-56" : "h-40 w-40"} />
        <div>
          <div className={`font-semibold ${big ? "text-2xl" : "text-lg"}`}>Martha</div>
          <div className="mt-1 text-sm text-muted">
            {status}
            {clock && state === "live" && <span className="tabular-nums"> · {clock}</span>}
          </div>
        </div>
        {state === "error" ? (
          <p className="max-w-xs text-sm text-bad">{call.error}</p>
        ) : (
          <p className={`max-w-sm text-balance text-ink/80 ${big ? "min-h-[4.5rem] text-base" : "min-h-[3.75rem] text-sm"}`}>{call.caption}</p>
        )}
        {state === "error" && (
          <button onClick={() => void start()} className="rounded-full border border-line px-4 py-2 text-sm">
            Try again
          </button>
        )}
      </div>
      <div className={big ? "pb-[max(2.5rem,calc(env(safe-area-inset-bottom)+1.5rem))]" : "pb-8"}>{controls(big)}</div>
    </>
  );

  return (
    <>
      {/* Phone: full screen */}
      <div role="dialog" aria-label="Call with Martha" className="fixed inset-0 z-[60] flex flex-col bg-gradient-to-b from-bg via-bg to-surface pt-[env(safe-area-inset-top)] lg:hidden">
        <div className="flex justify-start px-4 pt-3">
          <button onClick={() => setSmall(true)} aria-label="Shrink call" className="grid h-10 w-10 place-items-center rounded-full text-muted hover:bg-hover">
            <Chevron />
          </button>
        </div>
        {body(true)}
      </div>

      {/* Desktop: side panel */}
      <aside aria-label="Call with Martha" className="fixed inset-y-0 right-0 z-[55] hidden w-[340px] flex-col border-l border-line bg-bg shadow-2xl lg:flex">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <span className="text-sm font-medium">On a call</span>
          <button onClick={() => setSmall(true)} className="rounded-md px-2 py-1 text-xs text-muted hover:bg-hover">
            Minimise
          </button>
        </div>
        {body(false)}
      </aside>
    </>
  );
}

export function CallMartha({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <button type="button" onClick={callMartha} className={className}>
      {children}
    </button>
  );
}
