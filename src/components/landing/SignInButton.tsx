"use client";
import { useEffect, useRef } from "react";
import { Logo } from "@/components/Logo";
import { SignInForm } from "@/components/SignInForm";
import { APP_NAME } from "@/lib/brand";

/** Opens the magic-link form in a sheet (bottom sheet on phones, centred card on desktop). */
export function SignInButton({ className, children }: { className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    // Deep links: /#sign-in, or a bounce back from /auth/callback with ?error=…
    const params = new URLSearchParams(window.location.search);
    if (window.location.hash === "#sign-in" || params.has("error")) ref.current?.showModal();
  }, []);

  return (
    <>
      <button type="button" className={className} onClick={() => ref.current?.showModal()}>
        {children}
      </button>
      <dialog
        ref={ref}
        aria-label={`Sign in to ${APP_NAME}`}
        onClick={(e) => e.target === ref.current && ref.current?.close()}
        className="signin-sheet m-0 mt-auto w-full max-w-none bg-transparent p-0 text-white backdrop:bg-black/60 backdrop:backdrop-blur-sm min-[640px]:m-auto min-[640px]:max-w-md"
      >
        <div className="rounded-t-3xl border border-white/10 bg-[#111]/95 p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl min-[640px]:rounded-3xl">
          <div className="mb-6 flex items-center justify-between">
            <span className="flex items-center gap-2 text-sm font-medium tracking-wide text-white/80">
              <Logo size={20} className="text-[#f3efe7]" /> {APP_NAME}
            </span>
            <button
              type="button"
              onClick={() => ref.current?.close()}
              aria-label="Close"
              className="grid size-11 place-items-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-white"
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
          <h2 className="mb-1 text-2xl font-semibold text-white">Welcome back</h2>
          <p className="mb-6 text-sm text-white/60">Private to Nitya. Sign in with a one-time email link.</p>
          <SignInForm />
        </div>
      </dialog>
    </>
  );
}
