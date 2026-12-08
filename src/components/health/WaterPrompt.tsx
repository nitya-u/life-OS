"use client";
import { useSearchParams, useRouter } from "next/navigation";
import { useTransition } from "react";
import { addWater } from "@/app/(app)/health/actions";

/** Shown when Nitya taps a water reminder (iPhone notifications have no buttons). */
export function WaterPrompt() {
  const sp = useSearchParams();
  const router = useRouter();
  const [pending, start] = useTransition();
  const ml = Number(sp.get("water"));
  if (!ml) return null;
  const log = (v: number) =>
    start(async () => {
      await addWater(v);
      router.replace("/health");
    });
  return (
    <div className="card mb-4 flex flex-wrap items-center justify-between gap-3 border-fitness">
      <p className="text-sm">Had some water?</p>
      <div className="flex gap-2">
        <button className="btn" disabled={pending} onClick={() => log(250)}>A glass</button>
        <button className="btn-quiet" disabled={pending} onClick={() => log(500)}>500 ml</button>
        <button className="btn-quiet" disabled={pending} onClick={() => router.replace("/health")}>Not yet</button>
      </div>
    </div>
  );
}
