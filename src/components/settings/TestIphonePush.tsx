"use client";
import { useState, useTransition } from "react";
import { testIphonePush } from "@/app/(app)/settings/iphone-actions";

/** "Send a test notification" for the paired iPhone apps. */
export function TestIphonePush() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-3">
      <button type="button" className="btn-quiet btn-sm" disabled={pending} onClick={() => start(async () => setMsg((await testIphonePush()).message))}>
        {pending ? "Sending…" : "Send a test notification"}
      </button>
      {msg && <span className="text-xs text-muted">{msg}</span>}
    </div>
  );
}
