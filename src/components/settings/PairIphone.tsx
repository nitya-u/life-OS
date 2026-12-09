"use client";
import { useActionState, useState } from "react";
import { pairIphone, type PairState } from "@/app/(app)/settings/iphone-actions";

/** Pairs the Haven iPhone app: makes a device token and hands it over by link (on the phone) or by code (on a computer). */
export function PairIphone() {
  const [state, action, pending] = useActionState<PairState, FormData>(pairIphone, null);
  const [copied, setCopied] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  if (state?.token && state.link && state.token !== done) {
    return (
      <div className="space-y-3">
        <p className="text-sm">
          <span className="font-medium">{state.name}</span> is ready. On the iPhone, tap the button below. On a computer, copy the code and paste it into the Haven app.
        </p>
        <a href={state.link} className="btn inline-flex">
          Open in the Haven app
        </a>
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-md bg-surface px-2 py-1.5 text-xs">{state.token}</code>
          <button
            type="button"
            className="btn-quiet btn-sm"
            onClick={() => {
              void navigator.clipboard.writeText(state.token!);
              setCopied(true);
            }}
          >
            {copied ? "Copied" : "Copy code"}
          </button>
        </div>
        <button type="button" className="btn-quiet btn-sm" onClick={() => setDone(state.token!)}>
          Done
        </button>
        <p className="text-xs text-faint">This code is shown once. Anyone holding it can see your widgets and open Haven, so keep it to yourself; you can unpair below at any time.</p>
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-wrap gap-2">
      <input name="name" placeholder="Device name, e.g. Fold" className="field min-w-0 flex-1" maxLength={60} />
      <button className="btn" disabled={pending}>
        {pending ? "Pairing…" : "Pair iPhone"}
      </button>
      {state?.error && <p className="w-full text-sm text-bad">{state.error}</p>}
    </form>
  );
}
