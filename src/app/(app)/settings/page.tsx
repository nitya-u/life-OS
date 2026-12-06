import { Suspense } from "react";
import { Loading } from "@/components/Loading";
import { serverClient } from "@/lib/supabase/server";
import { addBusiness, addPerson, addSharedMailbox } from "../actions";

async function SettingsContent({ searchParams }: PageProps<"/settings">) {
  const params = await searchParams;
  const db = await serverClient();
  const [{ data: businesses }, { data: accounts }, { data: people }] = await Promise.all([
    db.from("businesses").select("id, slug, name, domains").order("name"),
    db.from("connected_accounts").select("id, provider, mailbox_type, external_account_id, status, last_synced_at, last_error, businesses(name)").order("created_at"),
    db.from("people").select("id, name, emails, role, businesses(name)").order("name"),
  ]);
  const input = "rounded-lg bg-slate-100 px-3 py-2 dark:bg-slate-800";
  const msUsers = (accounts ?? []).filter((a) => a.provider === "microsoft" && a.mailbox_type === "user");

  return (
    <>
      <h1 className="text-2xl font-semibold">Settings</h1>
      {params.error && <p className="card text-sm text-rose-600">{String(params.error)}</p>}
      {params.connected && <p className="card text-sm text-emerald-600">Connected. The first 14 days of mail are being pulled in now.</p>}

      <section className="card">
        <h2 className="text-sm font-semibold text-slate-500">Connected accounts</h2>
        <ul className="mt-2 space-y-2 text-sm">
          {(accounts ?? []).map((a) => (
            <li key={a.id}>
              <p className="font-medium">
                {a.external_account_id}{" "}
                <span className="chip bg-slate-100 text-slate-500">
                  {a.provider === "microsoft" ? "Outlook" : "Google"}
                  {a.mailbox_type === "shared" ? " · shared" : ""}
                </span>{" "}
                <span className={`chip ${a.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>{a.status}</span>
              </p>
              <p className="text-xs text-slate-500">
                {(a.businesses as unknown as { name: string } | null)?.name ?? "No business"} · last sync{" "}
                {a.last_synced_at ? new Date(a.last_synced_at).toLocaleString("en-IN", { timeZone: "Asia/Calcutta" }) : "never"}
                {a.last_error ? ` · ${a.last_error}` : ""}
              </p>
            </li>
          ))}
          {!accounts?.length && <li className="text-slate-500">No accounts yet.</li>}
        </ul>
        <p className="mt-4 text-xs text-slate-500">Connect each business&apos;s mailbox (mail + calendar):</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {(businesses ?? []).map((b) => (
            <a key={b.id} href={`/api/google/connect?business=${b.slug}`} className="rounded-full bg-sky-600 px-3 py-1 text-sm text-white">
              + Google for {b.name}
            </a>
          ))}
          {(businesses ?? []).map((b) => (
            <a key={`ms-${b.id}`} href={`/api/microsoft/connect?business=${b.slug}`} className="rounded-full bg-indigo-600 px-3 py-1 text-sm text-white">
              + Outlook for {b.name}
            </a>
          ))}
        </div>
        {msUsers.length > 0 && (
          <form action={addSharedMailbox} className="mt-4 grid gap-2 text-sm">
            <p className="text-xs text-slate-500">Add an Outlook shared inbox (e.g. contact@) you can open from your own login:</p>
            <input name="address" type="email" placeholder="contact@prospicience.in" required className={input} />
            <select name="via" className={input}>
              {msUsers.map((a) => (
                <option key={a.id} value={a.id}>
                  via {a.external_account_id}
                </option>
              ))}
            </select>
            <select name="business_id" className={input}>
              {(businesses ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <button className="rounded-full bg-indigo-600 py-2 text-white">Add shared inbox</button>
          </form>
        )}
      </section>

      <section className="card">
        <h2 className="text-sm font-semibold text-slate-500">Businesses</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {(businesses ?? []).map((b) => (
            <li key={b.id}>
              {b.name} <span className="text-slate-400">{b.domains.join(", ")}</span>
            </li>
          ))}
        </ul>
        <form action={addBusiness} className="mt-3 grid gap-2 text-sm">
          <input name="name" placeholder="Business name" required className={input} />
          <input name="domains" placeholder="Email domains, e.g. socialsherpa.com" className={input} />
          <input name="description" placeholder="What it does (helps the brain tag tasks)" className={input} />
          <button className="rounded-full bg-slate-900 py-2 text-white dark:bg-slate-100 dark:text-slate-900">Add business</button>
        </form>
      </section>

      <section className="card">
        <h2 className="text-sm font-semibold text-slate-500">Team (for delegation)</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {(people ?? []).map((p) => (
            <li key={p.id}>
              {p.name} <span className="text-slate-400">{p.role ?? ""} {(p.businesses as unknown as { name: string } | null)?.name ?? ""}</span>
            </li>
          ))}
        </ul>
        <form action={addPerson} className="mt-3 grid gap-2 text-sm">
          <input name="name" placeholder="Name" required className={input} />
          <input name="email" placeholder="Work email" className={input} />
          <input name="role" placeholder="Role, e.g. Account manager" className={input} />
          <input name="strengths" placeholder="Send them: e.g. invoices, scheduling, design tweaks" className={input} />
          <select name="business_id" className={input}>
            {(businesses ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <button className="rounded-full bg-slate-900 py-2 text-white dark:bg-slate-100 dark:text-slate-900">Add person</button>
        </form>
      </section>
    </>
  );
}

export default function SettingsPage(props: PageProps<"/settings">) {
  return (
    <Suspense fallback={<Loading />}>
      <SettingsContent {...props} />
    </Suspense>
  );
}
