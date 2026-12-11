"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

const EVERY_MS = 3.5 * 60_000; // Nitya (11 Dec): screens show fresh data every 3-4 minutes
const ON_RETURN_AFTER_MS = 30_000; // coming back to the tab or app refreshes if the data is older than this

/**
 * True while Nitya is mid-typing (a focused field with text in it). Open panels and pop-ups are fine:
 * router.refresh() keeps client state, so only half-typed text is worth protecting.
 */
function busy() {
  const el = document.activeElement as HTMLInputElement | HTMLTextAreaElement | HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable) return !!el.textContent?.trim();
  if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") return !!(el as HTMLInputElement).value?.trim();
  return false;
}

/**
 * Keeps every app screen current: re-fetches the page's server data every 3.5 minutes while it is
 * visible, and at once when the tab, window or iPhone app comes back to the front. router.refresh()
 * keeps scroll position and anything typed in client components.
 */
export function AutoRefresh() {
  const router = useRouter();
  const last = useRef(0);

  useEffect(() => {
    last.current = Date.now(); // the page was just rendered with fresh data
    const refresh = () => {
      if (document.visibilityState !== "visible" || busy()) return;
      last.current = Date.now();
      router.refresh();
    };
    const timer = setInterval(() => {
      if (Date.now() - last.current >= EVERY_MS - 1_000) refresh();
    }, 30_000);
    const onReturn = () => {
      if (document.visibilityState === "visible" && Date.now() - last.current > ON_RETURN_AFTER_MS) refresh();
    };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    window.addEventListener("pageshow", onReturn);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
      window.removeEventListener("pageshow", onReturn);
    };
  }, [router]);

  return null;
}
