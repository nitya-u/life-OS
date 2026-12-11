"use client";

/**
 * Talks to the Haven iPhone app around the web page (ios/Haven/HavenWebView.swift). In a plain
 * browser these do nothing and the page falls back to its own bell, wake lock and speech.
 */
type Msg = { type: "rest"; seconds: number; exercise?: string | null } | { type: "restCancel" } | { type: "awake"; on: boolean } | { type: "dictate"; on: boolean };

type W = Window & {
  havenNative?: { v: number; rest?: boolean; dictate?: boolean };
  webkit?: { messageHandlers?: { haven?: { postMessage: (m: Msg) => void } } };
  havenDictation?: (r: { text: string; final: boolean; error?: string }) => void;
};

const w = () => (typeof window === "undefined" ? null : (window as W));

export const inApp = () => !!w()?.webkit?.messageHandlers?.haven;
export const appCan = (k: "rest" | "dictate") => inApp() && !!w()?.havenNative?.[k];

export function toApp(m: Msg) {
  try {
    w()?.webkit?.messageHandlers?.haven?.postMessage(m);
  } catch {}
}

/** The app reports dictated words here: partial text while he speaks, then final. */
export function onAppDictation(fn: ((r: { text: string; final: boolean; error?: string }) => void) | null) {
  const win = w();
  if (win) win.havenDictation = fn ?? undefined;
}
