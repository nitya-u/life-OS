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
  const linkError = useSearchParams().get("error");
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
    const { error } = await browserClient().auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback`, shouldCreateUser: false },
    });
    setSending(false);
    if (error) setError(error.message);
    else setSent(true);
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-4 p-6">
      <Logo size={56} />
      <h1 className="text-2xl font-semibold">Life OS</h1>
      {sent ? (
        <p className="text-sm text-slate-600">Check your email for a sign-in link.</p>
      ) : (
        <form onSubmit={submit} className="grid gap-3">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700"
          />
          <button disabled={sending} className="rounded-full bg-sky-600 py-2 text-white disabled:opacity-60">
            {sending ? "Sending…" : "Email me a link"}
          </button>
          {error && <p className="text-sm text-rose-600">{error}</p>}
        </form>
      )}
    </main>
  );
}
