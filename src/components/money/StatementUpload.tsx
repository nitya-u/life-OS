"use client";
import { useRef, useState, useTransition } from "react";

type Result = { ok: boolean; message: string };

/** Upload a bank statement for the weekly audit. Martha reads it in the background. */
export function StatementUpload({ action, accounts }: { action: (f: FormData) => Promise<Result>; accounts: { key: string; name: string }[] }) {
  const ref = useRef<HTMLFormElement>(null);
  const [msg, setMsg] = useState<Result | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      ref={ref}
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        start(async () => {
          const r = await action(fd);
          setMsg(r);
          if (r.ok) ref.current?.reset();
        });
      }}
      className="grid gap-2 sm:grid-cols-[1fr_auto_auto]"
    >
      <input name="file" type="file" required accept=".pdf,.csv,.tsv,.txt,application/pdf,text/csv" className="field" aria-label="Statement file" />
      <select name="account" required className="field" aria-label="Which account" defaultValue="">
        <option value="" disabled>
          Which account?
        </option>
        {accounts.map((a) => (
          <option key={a.key} value={a.key}>
            {a.name}
          </option>
        ))}
      </select>
      <button type="submit" disabled={pending} className="btn" aria-busy={pending}>
        {pending ? "Uploading…" : "Read it"}
      </button>
      {msg && <p className={`text-sm sm:col-span-3 ${msg.ok ? "text-good" : "text-bad"}`}>{msg.message}</p>}
    </form>
  );
}
