"use client";
import { useFormStatus } from "react-dom";

/** Submit button that shows progress while a server action runs. */
export function Submit({ children, pending, className = "btn" }: { children: React.ReactNode; pending?: React.ReactNode; className?: string }) {
  const s = useFormStatus();
  return (
    <button type="submit" disabled={s.pending} className={className} aria-busy={s.pending}>
      {s.pending ? (pending ?? "Working…") : children}
    </button>
  );
}
