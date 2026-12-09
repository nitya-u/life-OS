"use client";
import { useEffect, useState } from "react";

const b64ToBytes = (b64: string) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

/** True when this device subscribed with the key the server signs with now (a mismatch makes every push fail). */
const sameKey = (sub: PushSubscription, publicKey: string) => {
  const have = sub.options?.applicationServerKey;
  if (!have) return true;
  const a = new Uint8Array(have);
  const b = b64ToBytes(publicKey);
  return a.length === b.length && a.every((v, i) => v === b[i]);
};
const serverKey = async () => ((await (await fetch("/api/push")).json()) as { publicKey: string }).publicKey;
const save = (sub: PushSubscription, test: boolean) =>
  fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subscription: sub.toJSON(), test }) });

type State = "loading" | "unsupported" | "install" | "off" | "on" | "denied" | "working";

/**
 * Turns Martha's notifications on for this device. On iPhone this only works once Haven
 * is added to the Home Screen (iOS 16.4+) and opened from there.
 */
export function PushToggle() {
  const [state, setState] = useState<State>("loading");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setState(ios && !standalone ? "install" : "unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      const sub = await reg.pushManager.getSubscription();
      if (!sub) return setState("off");
      // "On" only if the server can really reach this device: same key, and the device saved again in case it was dropped.
      if (!sameKey(sub, await serverKey())) return setState("off");
      setState((await save(sub, false)).ok ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, []);

  const turnOn = async () => {
    setState("working");
    setError(null);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState(perm === "denied" ? "denied" : "off");
      const reg = await navigator.serviceWorker.ready;
      const publicKey = await serverKey();
      let sub = await reg.pushManager.getSubscription();
      if (sub && !sameKey(sub, publicKey)) {
        await sub.unsubscribe();
        sub = null;
      }
      sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
      const res = await save(sub, true);
      if (!res.ok) throw new Error((await res.json()).error ?? "Couldn't save");
      setState("on");
    } catch (e) {
      setError(String((e as Error).message ?? e));
      setState("off");
    }
  };

  const turnOff = async () => {
    setState("working");
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await fetch("/api/push", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
      await sub.unsubscribe();
    }
    setState("off");
  };

  if (state === "loading") return null;
  if (state === "install")
    return <p className="text-xs text-muted">For reminders on your iPhone: tap Share, then &quot;Add to Home Screen&quot;, open Haven from there and turn them on here.</p>;
  if (state === "unsupported") return <p className="text-xs text-muted">This browser can&apos;t show notifications.</p>;
  if (state === "denied") return <p className="text-xs text-muted">Notifications are blocked. Allow them for Haven in Settings, then come back.</p>;
  return (
    <div className="flex items-center justify-between gap-2">
      <p className="text-xs text-muted">{state === "on" ? "Reminders are on for this device." : "Get water reminders on this device."}</p>
      <button type="button" className="btn-quiet btn-sm" disabled={state === "working"} onClick={state === "on" ? turnOff : turnOn}>
        {state === "working" ? "…" : state === "on" ? "Turn off" : "Turn on"}
      </button>
      {error && <p className="text-xs text-bad">{error}</p>}
    </div>
  );
}
