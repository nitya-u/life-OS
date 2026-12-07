"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { browserClient } from "@/lib/supabase/browser";
import { Logo } from "@/components/Logo";

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const params = useSearchParams();
  const linkError = params.get("error");
  const [error, setError] = useState<string | null>(() => {
    const e = linkError;
    return e === "not-allowed"
      ? "That email isn't allowed to sign in."
      : e === "link-failed"
        ? "That link didn't work (it may have expired or been opened in a different browser). Request a new one."
        : null;
  });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (sending) return;
    setSending(true);
    setError(null);
    // Where to land after the emailed link (e.g. the Claude connector's authorize page). Read by /auth/finish.
    const next = params.get("next");
    document.cookie = next && next.startsWith("/") && !next.startsWith("//") ? `haven_next=${encodeURIComponent(next)}; path=/; max-age=3600; samesite=lax; secure` : "haven_next=; path=/; max-age=0";
    const { error } = await browserClient().auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback`, shouldCreateUser: false },
    });
    setSending(false);
    if (error) setError(error.message);
    else setSent(true);
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-5 p-6">
      <Logo size={48} />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Haven</h1>
        <p className="mt-1 text-sm text-muted">Sign in with your email. We&apos;ll send you a link.</p>
      </div>
      {sent ? (
        <p className="card text-sm">Check your email for a sign-in link. Open it on this device.</p>
      ) : (
        <form onSubmit={submit} className="grid gap-3">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            className="field"
          />
          <button disabled={sending} className="btn justify-center">
            {sending ? "Sending…" : "Email me a link"}
          </button>
          {error && <p className="text-sm text-bad">{error}</p>}
        </form>
      )}
    </main>
  );
}
