"use client";
import { useEffect, useRef, useState } from "react";

export function CallMe() {
  const [state, setState] = useState<"calling" | "ringing" | "error">("calling");
  const [error, setError] = useState("");
  const started = useRef(false);

  async function call() {
    setState("calling");
    const res = await fetch("/api/voice/call", { method: "POST", body: "{}" });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (res.ok) setState("ringing");
    else {
      setError(data.error ?? "Something went wrong.");
      setState("error");
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void call();
  }, []);

  return (
    <div className="mx-auto flex max-w-sm flex-col items-center gap-4 py-16 text-center">
      <p className="text-lg font-semibold">
        {state === "calling" && "Asking Martha to call you…"}
        {state === "ringing" && "Martha is calling you now."}
        {state === "error" && "Martha couldn't call."}
      </p>
      {state === "ringing" && <p className="text-sm text-muted">Your phone should ring in a few seconds.</p>}
      {state === "error" && (
        <>
          <p className="text-sm text-muted">{error}</p>
          <button onClick={() => void call()} className="rounded-full border border-line px-4 py-2 text-sm">
            Try again
          </button>
        </>
      )}
    </div>
  );
}
