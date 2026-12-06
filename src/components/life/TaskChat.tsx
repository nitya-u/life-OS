"use client";
import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Icon } from "@/components/ui/icons";

type Turn = { role: "user" | "assistant"; text: string };
const QUICK = ["Already done", "Not a task, and why…", "Give this to…", "Handle it for me"];

/** A small chat with Martha about one task: teach her, delegate, or have her close it. */
export function TaskChat({ taskId, className = "" }: { taskId: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const page = usePathname();

  async function send(message: string) {
    if (!message.trim() || busy) return;
    if (message.endsWith("…")) {
      setText(message.slice(0, -1) + " ");
      return;
    }
    const next = [...turns, { role: "user" as const, text: message.trim() }];
    setTurns(next);
    setText("");
    setBusy(true);
    try {
      const r = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ history: next.slice(-8), task: taskId, page }) });
      const j = (await r.json()) as { reply?: string; error?: string };
      setTurns([...next, { role: "assistant", text: j.reply ?? j.error ?? "Something went wrong." }]);
      router.refresh();
    } catch {
      setTurns([...next, { role: "assistant", text: "I couldn't reach Haven just now." }]);
    } finally {
      setBusy(false);
    }
  }

  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className={`btn-quiet btn-sm ${className}`} aria-label="Talk to Martha about this task">
        <Icon.spark size={13} /> Martha
      </button>
    );

  return (
    <div className={`mt-2 w-full rounded-lg border border-line bg-surface p-2 ${className}`}>
      {turns.length === 0 && (
        <div className="mb-2 flex flex-wrap gap-1">
          {QUICK.map((q) => (
            <button key={q} type="button" onClick={() => void send(q)} className="chip hover:text-ink">
              {q}
            </button>
          ))}
        </div>
      )}
      {turns.map((t, i) => (
        <p key={i} className={`mb-1.5 text-sm ${t.role === "user" ? "text-muted" : ""}`}>
          {t.role === "user" ? "You: " : ""}
          {t.text}
        </p>
      ))}
      {busy && <p className="mb-1.5 animate-pulse text-xs text-muted">Martha is on it…</p>}
      <form
        className="flex items-center gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoFocus
          placeholder="Tell Martha: done, not a task, give to Rahela, reply for me…"
          className="field flex-1 py-1.5 text-sm"
        />
        <button className="btn btn-sm" disabled={busy || !text.trim()} aria-label="Send">
          <Icon.send size={14} />
        </button>
        <button type="button" onClick={() => setOpen(false)} className="btn-quiet btn-sm" aria-label="Close">
          <Icon.x size={14} />
        </button>
      </form>
    </div>
  );
}
