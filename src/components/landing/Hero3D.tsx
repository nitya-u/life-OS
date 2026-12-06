"use client";
import dynamic from "next/dynamic";
import { useCallback, useState } from "react";

const HeroScene = dynamic(() => import("./HeroScene"), { ssr: false });

/** The WebGL scene fades in once its first frame is drawn; until then the hero is text on its gradient. */
export function Hero3D() {
  const [ready, setReady] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  return (
    <div className={`absolute inset-0 transition-opacity duration-1000 ${ready ? "opacity-100" : "opacity-0"}`} aria-hidden="true">
      <HeroScene onReady={onReady} />
    </div>
  );
}
