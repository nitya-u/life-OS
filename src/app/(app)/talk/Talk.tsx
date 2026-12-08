"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMarthaCall } from "@/components/martha/useMarthaCall";

/** Live voice with Martha in the browser, or have her ring your phone. */
export function Talk() {
  const router = useRouter();
  const call = useMarthaCall(() => router.refresh());
  const [ring, setRing] = useState<"" | "calling" | "ringing" | string>("");

  async function ringPhone() {
    setRing("calling");
    const res = await fetch("/api/voice/call", { method: "POST", body: JSON.stringify({ provider: "openai" }) });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    setRing(res.ok ? "ringing" : (data.error ?? "Martha couldn't call."));
  }

  const live = call.state === "live";
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center gap-5 py-16 text-center">
      <div className={`h-28 w-28 rounded-full border border-line transition-transform duration-300 ${live ? (call.speaking ? "scale-110 bg-white/20" : "scale-100 bg-white/10") : "bg-white/5"}`} />
      <p className="text-lg font-semibold">
        {call.state === "idle" && (ring === "ringing" ? "Martha is calling your phone." : "Talk to Martha")}
        {call.state === "connecting" && "Connecting…"}
        {live && (call.muted ? "Muted" : call.speaking ? "Martha is talking" : "Listening")}
        {call.state === "error" && "That didn't work."}
      </p>
      {call.state === "error" && <p className="text-sm text-muted">{call.error}</p>}
      {ring && ring !== "calling" && ring !== "ringing" && <p className="text-sm text-muted">{ring}</p>}
      {live ? (
        <div className="flex gap-3">
          <button onClick={call.toggleMute} className="rounded-full border border-line px-5 py-2 text-sm">
            {call.muted ? "Unmute" : "Mute"}
          </button>
          <button onClick={call.hangUp} className="rounded-full bg-bad px-6 py-2 text-sm font-medium text-white">
            Hang up
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <button onClick={() => void call.start()} disabled={call.state === "connecting"} className="rounded-full bg-white px-6 py-2 text-sm font-medium text-black disabled:opacity-50">
            Talk here
          </button>
          <button onClick={() => void ringPhone()} disabled={ring === "calling"} className="rounded-full border border-line px-6 py-2 text-sm disabled:opacity-50">
            Ring my phone
          </button>
        </div>
      )}
      <p className="text-xs text-muted">You can talk over her any time.</p>
    </div>
  );
}
