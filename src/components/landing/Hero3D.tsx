"use client";
import dynamic from "next/dynamic";
import { useCallback, useState } from "react";
import { Logo } from "@/components/Logo";

const HeroScene = dynamic(() => import("./HeroScene"), { ssr: false });

/** Static mark first (instant, no JS), then the WebGL scene fades in over it once its first frame is drawn. */
export function Hero3D() {
  const [ready, setReady] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  return (
    <div className="absolute inset-0" aria-hidden="true">
      <div
        className={`pointer-events-none absolute inset-x-0 top-[12%] flex justify-center transition-opacity duration-700 min-[1024px]:inset-y-0 min-[1024px]:top-0 min-[1024px]:left-auto min-[1024px]:right-[8%] min-[1024px]:items-center ${ready ? "opacity-0" : "opacity-100"}`}
      >
        <Logo size={180} className="text-[#f3efe7] opacity-90" />
      </div>
      <div className={`absolute inset-0 transition-opacity duration-1000 ${ready ? "opacity-100" : "opacity-0"}`}>
        <HeroScene onReady={onReady} />
      </div>
    </div>
  );
}
