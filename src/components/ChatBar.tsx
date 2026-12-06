"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Turn = { role: "user" | "assistant"; text: string };

// Minimal typing for the browser speech API (not in TypeScript's DOM lib).
type Recognition = {
  lang: string;
  interimResults: boolean;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onend: () => void;
  start: () => void;
  stop: () => void;
};

/**
 * Chat + tap-to-talk across the bottom of every screen.
 * Voice uses the browser's built-in recognition for now; it's unreliable on iPhone
 * Safari, so a paid speech API replaces it in the voice-polish phase.
 */
export function ChatBar() {
  const [text, setText] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const recRef = useRef<Recognition | null>(null);
  const router = useRouter();

  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  }, []);

  async function send(message: string) {
    if (!message.trim() || busy) return;
    const next = [...turns, { role: "user" as const, text: message }];
    setTurns(next);
    setText("");
    setOpen(true);
    setBusy(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ history: next.slice(-12) }),
      });
      const data = (await res.json()) as { reply?: string; error?: string };
      setTurns([...next, { role: "assistant", text: data.reply ?? data.error ?? "Something went wrong." }]);
      router.refresh(); // pick up anything the assistant logged
    } finally {
      setBusy(false);
    }
  }

  function toggleVoice() {
    const W = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const Ctor = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!Ctor) {
      setOpen(true);
      setTurns((t) => [...t, { role: "assistant", text: "Voice isn't available in this browser yet. Type for now." }]);
      return;
    }
    if (listening) {
      recRef.current?.stop();
      return;
    }
    const rec = new Ctor();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.onresult = (e) => {
      const said = Array.from(e.results).map((r) => r[0].transcript).join(" ");
      void send(said);
    };
    rec.onend = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  }

  return (
    <div className="border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      {open && turns.length > 0 && (
        <div className="max-h-[45vh] space-y-2 overflow-y-auto px-4 pt-3 text-sm">
          <button onClick={() => setOpen(false)} className="float-right text-xs text-slate-400">
            Hide
          </button>
          {turns.map((t, i) => (
            <p key={i} className={t.role === "user" ? "text-right text-slate-500" : "whitespace-pre-wrap"}>
              {t.text}
            </p>
          ))}
          {busy && <p className="text-slate-400">Thinking…</p>}
        </div>
      )}
      <form
        className="flex items-center gap-2 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => setOpen(true)}
          placeholder="Log a meal, a thought, a task… or ask anything"
          className="flex-1 rounded-full bg-slate-100 px-4 py-2.5 text-sm outline-none dark:bg-slate-800"
        />
        <button
          type="button"
          onClick={toggleVoice}
          aria-label="Tap to talk"
          className={`h-10 w-10 rounded-full text-white ${listening ? "animate-pulse bg-rose-500" : "bg-sky-600"}`}
        >
          {listening ? "■" : "🎙"}
        </button>
      </form>
    </div>
  );
}
