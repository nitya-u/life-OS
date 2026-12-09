"use client";

export type MarthaOpen = { prompt?: string; send?: boolean; mode?: "chat" | "discovery" | "teach" | "recalibrate" | "health" };

export function openMartha(detail: MarthaOpen = {}) {
  window.dispatchEvent(new CustomEvent<MarthaOpen>("martha:open", { detail }));
}

/** Any button that opens Martha, optionally with a starting message. */
export function OpenMartha({ children, className, prompt, send, mode, "aria-label": label }: MarthaOpen & { children: React.ReactNode; className?: string; "aria-label"?: string }) {
  return (
    <button type="button" className={className} aria-label={label} onClick={() => openMartha({ prompt, send, mode })}>
      {children}
    </button>
  );
}
