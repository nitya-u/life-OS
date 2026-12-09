"use client";

import { useState } from "react";
import { Icon } from "@/components/ui/icons";
import { openMartha, type MarthaOpen } from "./OpenMartha";

/**
 * A one-line "just tell Martha" box (Nitya, 9 Dec): logging an expense, a meal or a journal
 * thought is a message to Martha, never a form. `lead` frames the message so she knows where it goes.
 */
export function AskBar({ placeholder, lead = "", mode, multiline = false, className = "" }: { placeholder: string; lead?: string; mode?: MarthaOpen["mode"]; multiline?: boolean; className?: string }) {
  const [text, setText] = useState("");
  const send = () => {
    const t = text.trim();
    if (!t) return openMartha({ mode });
    openMartha({ prompt: lead ? `${lead}\n\n${t}` : t, send: true, mode });
    setText("");
  };
  return (
    <form
      className={`flex items-end gap-2 rounded-3xl border border-line bg-raised py-1.5 pl-4 pr-1.5 ${className}`}
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      {multiline ? (
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={4}
          placeholder={placeholder}
          aria-label={placeholder}
          className="min-h-24 min-w-0 flex-1 resize-y bg-transparent py-1.5 text-[15px] outline-none placeholder:text-muted"
        />
      ) : (
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={placeholder} enterKeyHint="send" className="h-9 min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted" />
      )}
      <button type="submit" aria-label={text.trim() ? "Send to Martha" : "Talk to Martha"} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink text-bg">
        {text.trim() ? <Icon.arrow size={16} /> : <Icon.mic size={17} />}
      </button>
    </form>
  );
}
