"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Icon } from "@/components/ui/icons";
import type { MarthaOpen } from "./OpenMartha";
import { callMartha } from "./CallDock";

type Turn = { role: "user" | "assistant"; text: string; deep?: boolean; at?: number };
/** A chat left this long (or saved before turns had times) opens as a new chat, so another day's requests aren't replayed. */
const STALE_MS = 6 * 60 * 60 * 1000;
type Mode = NonNullable<MarthaOpen["mode"]>;

// Minimal typing for the browser speech API (not in TypeScript's DOM lib).
type Recognition = {
  lang: string;
  interimResults: boolean;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onend: () => void;
  onerror: ((e: { error?: string }) => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
};

const STORE = "haven-martha-turns";
const DEEP_STORE = "haven-martha-deep";
const CONVO_STORE = "haven-martha-convo";
const SUGGESTIONS = [
  "What's waiting on me?",
  "Plan my week",
  "What should I delegate?",
  "Log 40 min strength",
  "How's my week balanced?",
];

/**
 * Martha, from anywhere: a right-hand drawer on the web, a full sheet on the phone.
 * Opened by the "martha:open" event (see OpenMartha), optionally with a prompt.
 */
export function MarthaPanel({ endpoint = "/api/chat", name = "Martha", suggestions = SUGGESTIONS }: { endpoint?: string; name?: string; suggestions?: string[] }) {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  // What Martha has written so far in the reply in progress, or the look-up she is on.
  const [live, setLive] = useState<{ text: string; step: string | null } | null>(null);
  const [mode, setMode] = useState<Mode>("chat");
  // Sonnet by default; Opus for strategic conversations. Remembered for this conversation only.
  const [deep, setDeep] = useState(false);
  const canGoDeep = endpoint === "/api/chat";
  // Names this conversation so Martha keeps what she looked up between messages; "New chat" changes it.
  const convoRef = useRef<string | null>(null);
  const conversation = useCallback(() => {
    if (!convoRef.current) {
      try {
        convoRef.current = sessionStorage.getItem(CONVO_STORE + endpoint) ?? crypto.randomUUID();
        sessionStorage.setItem(CONVO_STORE + endpoint, convoRef.current);
      } catch {
        convoRef.current = null;
      }
    }
    return convoRef.current;
  }, [endpoint]);
  const newChat = useCallback(() => {
    convoRef.current = null;
    try {
      sessionStorage.removeItem(CONVO_STORE + endpoint);
    } catch {}
    setTurns([]);
    setMode("chat");
  }, [endpoint]);
  const [listening, setListening] = useState(false);
  const recRef = useRef<Recognition | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const router = useRouter();
  const path = usePathname();

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(STORE + endpoint);
      const restored = saved ? (JSON.parse(saved) as Turn[]) : [];
      const lastAt = restored[restored.length - 1]?.at;
      if (restored.length && typeof lastAt === "number" && Date.now() - lastAt < STALE_MS)
        // eslint-disable-next-line react-hooks/set-state-in-effect -- restore this tab's conversation once on mount
        setTurns(restored);
      else if (restored.length) {
        // Another day's chat: start fresh rather than send it back to Martha as if it were today's.
        sessionStorage.removeItem(STORE + endpoint);
        sessionStorage.removeItem(CONVO_STORE + endpoint);
      }
      if (sessionStorage.getItem(DEEP_STORE + endpoint) === "1") setDeep(true);
    } catch {}
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {});
  }, [endpoint]);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORE + endpoint, JSON.stringify(turns.slice(-30)));
    } catch {}
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [turns, endpoint]);

  useEffect(() => {
    if (live) listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [live]);

  useEffect(() => {
    try {
      sessionStorage.setItem(DEEP_STORE + endpoint, deep ? "1" : "0");
    } catch {}
  }, [deep, endpoint]);

  const send = useCallback(
    async (message: string, m: Mode = mode) => {
      if (!message.trim() || busy) return;
      // A tab left open overnight starts a new chat on the next message.
      const lastAt = turns[turns.length - 1]?.at;
      const stale = turns.length > 0 && (typeof lastAt !== "number" || Date.now() - lastAt > STALE_MS);
      if (stale) {
        convoRef.current = null;
        try {
          sessionStorage.removeItem(CONVO_STORE + endpoint);
        } catch {}
      }
      const next = [...(stale ? [] : turns), { role: "user" as const, text: message.trim(), at: Date.now() }];
      setTurns(next);
      setText("");
      if (inputRef.current) inputRef.current.style.height = "";
      setBusy(true);
      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ history: next.slice(-16).map(({ role, text, at }) => ({ role, text, at })), mode: m, page: path, deep: canGoDeep && deep, stream: canGoDeep, conversation: canGoDeep ? conversation() : undefined }),
        });
        let data: { reply?: string; error?: string; deep?: boolean } = {};
        if (res.ok && res.body && (res.headers.get("content-type") ?? "").includes("ndjson")) {
          // Martha's words arrive as she writes them; a look-up shows as a short status line.
          const reader = res.body.getReader();
          const dec = new TextDecoder();
          let buf = "";
          let partial = "";
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            let nl: number;
            while ((nl = buf.indexOf("\n")) >= 0) {
              const line = buf.slice(0, nl).trim();
              buf = buf.slice(nl + 1);
              if (!line) continue;
              let ev: { t: string; v?: string; reply?: string; deep?: boolean };
              try {
                ev = JSON.parse(line);
              } catch {
                continue;
              }
              if (ev.t === "text") {
                partial += ev.v ?? "";
                setLive({ text: partial, step: null });
              } else if (ev.t === "step") {
                partial = "";
                setLive({ text: "", step: ev.v ?? "Looking that up" });
              } else if (ev.t === "done") data = { reply: ev.reply, deep: ev.deep };
            }
          }
          if (!data.reply) data = { reply: partial || undefined };
        } else {
          data = (await res.json()) as typeof data;
        }
        setTurns([...next, { role: "assistant", text: data.reply ?? data.error ?? "Something went wrong.", deep: data.deep || undefined, at: Date.now() }]);
        router.refresh();
      } catch {
        setTurns([...next, { role: "assistant", text: "I couldn't reach Haven just now. Try again in a moment.", at: Date.now() }]);
      } finally {
        setBusy(false);
        setLive(null);
      }
    },
    [busy, canGoDeep, conversation, deep, endpoint, mode, path, router, turns],
  );

  useEffect(() => {
    function onOpen(e: Event) {
      const d = (e as CustomEvent<MarthaOpen>).detail ?? {};
      setOpen(true);
      if (d.mode) setMode(d.mode);
      if (d.prompt && d.send) void send(d.prompt, d.mode ?? mode);
      else if (d.prompt) setText(d.prompt);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
    window.addEventListener("martha:open", onOpen);
    return () => window.removeEventListener("martha:open", onOpen);
  }, [send, mode]);

  // Deep link from the iPhone widgets (or anywhere): ?martha=1 opens this panel on arrival.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("martha") !== "1") return;
    url.searchParams.delete("martha");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    window.dispatchEvent(new CustomEvent<MarthaOpen>("martha:open", { detail: {} }));
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Ends dictation for sure: iPhone (above all the home-screen app) sometimes never fires onend,
  // which left the mic pulsing and the panel stuck.
  const endVoice = useCallback(() => {
    if (stopTimer.current) clearTimeout(stopTimer.current);
    stopTimer.current = null;
    const rec = recRef.current;
    recRef.current = null;
    if (rec) {
      rec.onresult = () => {};
      rec.onend = () => {};
      rec.onerror = null;
      try {
        (rec.abort ?? rec.stop).call(rec);
      } catch {}
    }
    setListening(false);
  }, []);

  useEffect(() => endVoice, [endVoice]);

  function toggleVoice() {
    if (listening) {
      // Keep what was heard: stop() lets a pending result arrive, then force-close shortly after.
      try {
        recRef.current?.stop();
      } catch {}
      if (stopTimer.current) clearTimeout(stopTimer.current);
      stopTimer.current = setTimeout(endVoice, 1500);
      return;
    }
    const W = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const Ctor = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!Ctor) {
      setTurns((t) => [...t, { role: "assistant", text: "Voice isn't available here yet. Type for now, or open Talk to Martha." }]);
      return;
    }
    let rec: Recognition;
    try {
      rec = new Ctor();
    } catch {
      setTurns((t) => [...t, { role: "assistant", text: "The mic didn't start. Type for now, or open Talk to Martha." }]);
      return;
    }
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.onresult = (e) => {
      const heard = Array.from(e.results).map((r) => r[0].transcript).join(" ");
      endVoice();
      void send(heard);
    };
    rec.onend = endVoice;
    rec.onerror = (e) => {
      endVoice();
      if (e.error === "not-allowed" || e.error === "service-not-allowed")
        setTurns((t) => [...t, { role: "assistant", text: "I can't use the mic here. Check Haven's microphone permission, or open Talk to Martha." }]);
    };
    recRef.current = rec;
    setListening(true);
    // Never leave the mic hanging: give up after 20 seconds.
    stopTimer.current = setTimeout(endVoice, 20_000);
    try {
      rec.start();
    } catch {
      endVoice();
    }
  }

  // iPhone Safari keeps the page height when the keyboard opens; size the sheet to what's actually visible.
  const [vv, setVv] = useState<{ h: number; top: number } | null>(null);
  useEffect(() => {
    const v = window.visualViewport;
    if (!open || !v) return;
    const fit = () => setVv(v.height < window.innerHeight - 1 ? { h: v.height, top: v.offsetTop } : null);
    v.addEventListener("resize", fit);
    v.addEventListener("scroll", fit);
    return () => {
      v.removeEventListener("resize", fit);
      v.removeEventListener("scroll", fit);
    };
  }, [open]);

  if (!open)
    return (
      // Within thumb reach on big screens (the sidebar's "Ask Martha" sits top left); phones use the tab bar.
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Ask ${name}`}
        data-web-chrome
        className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-[max(1.25rem,env(safe-area-inset-right))] z-40 hidden items-center gap-2 rounded-full border border-line bg-raised px-4 py-2.5 text-sm shadow-lg hover:bg-surface lg:flex"
      >
        <Icon.mic size={16} /> Ask {name}
      </button>
    );

  return (
    <div className="fixed inset-0 z-50 flex justify-end lg:pointer-events-none" style={vv ? { top: vv.top, height: vv.h, bottom: "auto" } : undefined} role="dialog" aria-label={name}>
      <button aria-label="Close" className="absolute inset-0 bg-black/40 lg:hidden" onClick={() => setOpen(false)} />
      <div className="pointer-events-auto relative flex h-full w-full flex-col border-l border-line bg-bg pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)] shadow-2xl lg:w-[420px]">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-ink text-xs font-semibold text-bg">{name[0]}</span>
            <div>
              <p className="text-sm font-semibold leading-tight">{name}</p>
              <p className="text-[11px] text-muted">
                {mode === "discovery" ? "Getting to know your goals" : mode === "teach" ? "Teaching me how you work" : mode === "recalibrate" ? "Recalibrating priorities" : mode === "health" ? "Your health coach" : "Here whenever you need me"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              className="btn-quiet btn-sm"
              onClick={() => {
                setOpen(false);
                callMartha();
              }}
            >
              Call
            </button>
            {turns.length > 0 && (
              <button
                className="btn-quiet btn-sm"
                onClick={() => {
                  newChat();
                  setDeep(false);
                }}
              >
                New chat
              </button>
            )}
            <button aria-label="Close" className="btn-quiet btn-sm" onClick={() => setOpen(false)}>
              <Icon.x size={14} />
            </button>
          </div>
        </div>

        <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4 text-[15px] leading-relaxed">
          {turns.length === 0 && (
            <div className="space-y-3">
              <p className="text-muted">Ask anything, or tell me something to remember. Tap the mic to dictate, or Call for a live conversation.</p>
              <div className="flex flex-wrap gap-1.5">
                {suggestions.map((s) => (
                  <button key={s} className="btn-quiet btn-sm" onClick={() => void send(s)}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {turns.map((t, i) => (
            <div key={i} className={t.role === "user" ? "ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-ink px-3 py-2 text-bg" : "max-w-[92%] whitespace-pre-wrap"}>
              {t.role === "assistant" ? <Linked text={t.text} /> : t.text}
              {t.deep && <span className="mt-1 block text-[11px] text-faint">Opus</span>}
            </div>
          ))}
          {busy && live?.text && (
            <div className="max-w-[92%] whitespace-pre-wrap">
              <Linked text={live.text} />
            </div>
          )}
          {busy && !live?.text && <p className="animate-pulse text-sm text-muted">{live?.step ? `${live.step}…` : `${name} is thinking…`}</p>}
        </div>

        <form
          className="border-t border-line p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          onSubmit={(e) => {
            e.preventDefault();
            void send(text);
          }}
        >
          <div className="rounded-2xl border border-line bg-raised focus-within:border-faint">
            <textarea
              ref={inputRef}
              rows={3}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                // Grow with the message (up to about half the screen), then scroll.
                const el = e.target;
                el.style.height = "auto";
                el.style.height = `${Math.min(el.scrollHeight, window.innerHeight * 0.45)}px`;
              }}
              onKeyDown={(e) => {
                // Enter sends on a keyboard; on a phone it's a new line and the button sends.
                if (e.key === "Enter" && !e.shiftKey && !matchMedia("(pointer: coarse)").matches) {
                  e.preventDefault();
                  void send(text);
                }
              }}
              placeholder={`Message ${name}`}
              className="block max-h-[45dvh] min-h-[4.5rem] w-full resize-none bg-transparent px-3.5 pt-3 text-[15px] leading-relaxed outline-none placeholder:text-faint"
            />
            <div className="flex items-center justify-between px-2 pb-2">
              <button type="button" onClick={toggleVoice} aria-label={listening ? "Stop listening" : "Talk"} className={`grid h-9 w-9 place-items-center rounded-full ${listening ? "animate-pulse bg-bad text-white" : "text-muted hover:text-ink"}`}>
                <Icon.mic size={18} />
              </button>
              {canGoDeep && (
                <button
                  type="button"
                  onClick={() => setDeep((d) => !d)}
                  aria-pressed={deep}
                  title={deep ? "Opus: deeper thinking for strategy. Costs about twice as much." : "Sonnet: fast and cheaper, for everyday asks. Tap for Opus."}
                  className={`ml-auto mr-2 rounded-full border px-2.5 py-1 text-[11px] font-medium ${deep ? "border-ink bg-ink text-bg" : "border-line text-muted hover:text-ink"}`}
                >
                  {deep ? "Opus · strategic" : "Sonnet · everyday"}
                </button>
              )}
              <button type="submit" aria-label="Send" disabled={busy || !text.trim()} className="grid h-9 w-9 place-items-center rounded-full bg-ink text-bg disabled:opacity-40">
                <Icon.send size={17} />
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

const LINK = /\[([^\]]+)\]\(((?:https?:\/\/|\/)[^)\s]+)\)|(https?:\/\/[^\s)]+|\/\?approve=[0-9a-f-]+)/g;

const BOLD = /\*\*([^*\n]+?)\*\*/g;

/** Plain text with Martha's **bold** shown as bold, not as asterisks (Nitya, 12 Dec). */
function bolded(text: string, key: string | number): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(BOLD)) {
    out.push(text.slice(last, m.index));
    out.push(<strong key={`${key}-b${m.index}`} className="font-semibold">{m[1]}</strong>);
    last = m.index! + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

/** Martha's replies with **bold**, markdown links, bare URLs and approval links made clickable. */
function Linked({ text }: { text: string }) {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(LINK)) {
    out.push(...bolded(text.slice(last, m.index), `t${last}`));
    const href = m[2] ?? m[3];
    const label = m[1] ?? (href.startsWith("/?approve=") ? "Review draft" : href);
    out.push(
      <a key={m.index} href={href} target={href.startsWith("/") ? undefined : "_blank"} rel="noreferrer" className="underline decoration-faint underline-offset-2 hover:decoration-ink">
        {label}
      </a>,
    );
    last = m.index! + m[0].length;
  }
  out.push(...bolded(text.slice(last), `t${last}`));
  return <>{out}</>;
}
