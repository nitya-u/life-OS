"use client";
import { useEffect, useState } from "react";
import { browserClient } from "@/lib/supabase/browser";
import { APP_NAME } from "@/lib/brand";

const ERRORS: Record<string, string> = {
  "not-allowed": `That email can't sign in here. ${APP_NAME} is private.`,
  "link-failed": "That link didn't work. It may have expired or been opened in a different browser. Request a new one.",
};

/** Magic-link sign-in. Only OWNER_EMAIL gets past /auth/callback; signups are off. */
export function SignInForm({ autoFocus = false }: { autoFocus?: boolean }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("error");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from the URL after hydration
    if (code) setError(ERRORS[code] ?? "Sign-in didn't work. Try again.");
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    // A second request would overwrite the PKCE verifier and break the first link.
    if (state === "sending") return;
    setState("sending");
    setError(null);
    // No post-sign-in redirect from here: clear any stale one left by /login?next=… (read by /auth/finish).
    document.cookie = "haven_next=; path=/; max-age=0";
    const { error } = await browserClient().auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback`, shouldCreateUser: false },
    });
    if (error) {
      setError(error.message);
      setState("idle");
    } else setState("sent");
  }

  if (state === "sent") {
    return (
      <div className="grid gap-2" role="status">
        <p className="text-lg font-medium text-white">Check your inbox.</p>
        <p className="text-sm text-white/60">
          A sign-in link is on its way to <span className="text-white">{email}</span>. It opens {APP_NAME} on this device.
        </p>
        <button type="button" onClick={() => setState("idle")} className="mt-2 justify-self-start text-sm text-white/60 underline-offset-4 hover:text-white hover:underline">
          Use a different email
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="grid gap-3">
      <label htmlFor="signin-email" className="text-sm text-white/70">
        Email
      </label>
      <input
        id="signin-email"
        type="email"
        required
        autoFocus={autoFocus}
        autoComplete="email"
        inputMode="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="you@example.com"
        className="h-12 rounded-xl bg-white/5 px-4 text-base text-white ring-1 ring-white/15 outline-none placeholder:text-white/30 focus:ring-2 focus:ring-[#ffb35c]"
      />
      <button
        disabled={state === "sending"}
        className="h-12 rounded-full bg-[#f3efe7] font-medium text-black transition hover:bg-white active:scale-[0.98] disabled:opacity-60"
      >
        {state === "sending" ? "Sending…" : "Email me a sign-in link"}
      </button>
      {error && (
        <p className="text-sm text-[#ff8a7a]" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
