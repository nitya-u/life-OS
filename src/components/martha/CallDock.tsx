"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useMarthaCall } from "./useMarthaCall";

/** Starts a live call with Martha from anywhere (the "martha:call" event). */
export function callMartha() {
  window.dispatchEvent(new Event("martha:call"));
}

/**
 * The live call bar. Lives in the app layout, so the call keeps going while you move
 * between pages, and the page refreshes after Martha does something.
 */
export function CallDock() {
  const router = useRouter();
  const call = useMarthaCall(() => router.refresh());
  const { start } = call;

  useEffect(() => {
    const go = () => void start();
    window.addEventListener("martha:call", go);
    return () => window.removeEventListener("martha:call", go);
  }, [start]);

  if (call.state === "idle") return null;
  return (
    <div role="status" className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border border-line bg-raised px-4 py-2 shadow-lg">
      <span className={`h-3 w-3 rounded-full ${call.state === "live" ? (call.speaking ? "animate-pulse bg-good" : "bg-good") : call.state === "error" ? "bg-bad" : "animate-pulse bg-warn"}`} />
      <span className="text-sm">
        {call.state === "connecting" && "Calling Martha…"}
        {call.state === "live" && (call.muted ? "Muted" : call.speaking ? "Martha is talking" : "Martha is listening")}
        {call.state === "error" && call.error}
      </span>
      {call.state === "live" && (
        <button onClick={call.toggleMute} className="rounded-full border border-line px-3 py-1 text-xs">
          {call.muted ? "Unmute" : "Mute"}
        </button>
      )}
      <button onClick={call.hangUp} className="rounded-full bg-bad px-3 py-1 text-xs font-medium text-white">
        {call.state === "error" ? "Close" : "Hang up"}
      </button>
    </div>
  );
}

export function CallMartha({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <button type="button" onClick={callMartha} className={className}>
      {children}
    </button>
  );
}
