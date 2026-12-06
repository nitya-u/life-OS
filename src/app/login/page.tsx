"use client";
import { useState } from "react";
import { browserClient } from "@/lib/supabase/browser";
import { Logo } from "@/components/Logo";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const { error } = await browserClient().auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback`, shouldCreateUser: false },
    });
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
          <button className="rounded-full bg-sky-600 py-2 text-white">Email me a link</button>
          {error && <p className="text-sm text-rose-600">{error}</p>}
        </form>
      )}
    </main>
  );
}
