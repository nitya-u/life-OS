"use client";
import { useCallback, useEffect, useState } from "react";
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";

type Item = { id: string; kind: string; title: string; holder: string | null; number_hint: string | null; issued_on: string | null; expires_on: string | null; file_path: string | null };
type Revealed = { number?: string | null; details?: string | null };

const KINDS: [string, string][] = [
  ["passport", "Passport"],
  ["pan", "PAN"],
  ["aadhaar", "Aadhaar"],
  ["driving_licence", "Driving licence"],
  ["voter_id", "Voter ID"],
  ["bank_account", "Bank account"],
  ["insurance", "Insurance"],
  ["vehicle", "Vehicle"],
  ["property", "Property"],
  ["tax", "Tax"],
  ["other", "Other"],
];
const kindLabel = (k: string) => KINDS.find(([v]) => v === k)?.[1] ?? k;

async function json<T>(r: Response): Promise<T> {
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error((j as { error?: string }).error ?? `Error ${r.status}`), { status: r.status });
  return j as T;
}

/** Documents (stored in Notion). Numbers and scans need Face ID / a passkey (5 minutes per unlock). */
export function Vault() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [shown, setShown] = useState<Record<string, Revealed>>({});
  const [msg, setMsg] = useState("");
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems(await json<Item[]>(await fetch("/api/vault")));
    } catch (e) {
      setMsg((e as Error).message);
      setItems([]);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first fetch of the list
    load();
  }, [load]);

  async function unlock(): Promise<boolean> {
    try {
      const opts = await json<Record<string, unknown> & { setup?: boolean }>(await fetch("/api/passkey/unlock"));
      if (opts.setup) {
        if (!confirm("Set up Face ID (a passkey) for your documents on this device?")) return false;
        const reg = await json<Parameters<typeof startRegistration>[0]["optionsJSON"]>(await fetch("/api/passkey/register"));
        const response = await startRegistration({ optionsJSON: reg });
        await json(await fetch("/api/passkey/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ response, label: navigator.platform }) }));
        return true;
      }
      const response = await startAuthentication({ optionsJSON: opts as unknown as Parameters<typeof startAuthentication>[0]["optionsJSON"] });
      await json(await fetch("/api/passkey/unlock", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ response }) }));
      return true;
    } catch (e) {
      setMsg((e as Error).message || "Face ID was cancelled.");
      return false;
    }
  }

  async function withUnlock<T>(fn: () => Promise<T>): Promise<T | null> {
    try {
      return await fn();
    } catch (e) {
      if ((e as { status?: number }).status !== 423) throw e;
      if (!(await unlock())) return null;
      return await fn();
    }
  }

  async function reveal(id: string) {
    setMsg("");
    if (shown[id]) {
      setShown((s) => Object.fromEntries(Object.entries(s).filter(([k]) => k !== id)));
      return;
    }
    try {
      const r = await withUnlock(() => fetch(`/api/vault/${id}`).then((x) => json<Revealed>(x)));
      if (r) setShown((s) => ({ ...s, [id]: r }));
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  async function openFile(id: string) {
    setMsg("");
    const w = window.open("about:blank", "_blank");
    const { unlocked } = await fetch("/api/passkey/status").then((r) => r.json());
    if (unlocked || (await unlock())) {
      if (w) w.location.href = `/api/vault/${id}/file`;
      else window.open(`/api/vault/${id}/file`, "_self");
    } else w?.close();
  }

  async function remove(id: string, title: string) {
    if (!confirm(`Delete ${title} from Documents?`)) return;
    try {
      await withUnlock(() => fetch(`/api/vault/${id}`, { method: "DELETE" }).then((x) => json(x)));
      load();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  async function add(form: FormData) {
    setMsg("");
    try {
      await json(await fetch("/api/vault", { method: "POST", body: form }));
      setAdding(false);
      load();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  return (
    <div className="space-y-4">
      {msg && <p className="text-sm text-bad">{msg}</p>}
      <div className="card">
        {items === null ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : items.length ? (
          <ul className="divide-y divide-line">
            {items.map((it) => (
              <li key={it.id} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm">
                      {it.title} <span className="text-xs text-muted">{kindLabel(it.kind)}{it.holder ? ` · ${it.holder}` : ""}</span>
                    </p>
                    <p className="text-xs text-faint">
                      {it.number_hint ? `•••• ${it.number_hint}` : "No number"}
                      {it.expires_on ? ` · expires ${it.expires_on}` : ""}
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    <button onClick={() => reveal(it.id)} className="btn-quiet btn-sm">
                      {shown[it.id] ? "Hide" : "Show"}
                    </button>
                    {it.file_path && (
                      <button onClick={() => openFile(it.id)} className="btn-quiet btn-sm">
                        Scan
                      </button>
                    )}
                    <button onClick={() => remove(it.id, it.title)} className="btn-quiet btn-sm" aria-label={`Delete ${it.title}`}>
                      Delete
                    </button>
                  </div>
                </div>
                {shown[it.id] && (
                  <div className="mt-2 rounded-lg bg-hover p-3 text-sm">
                    {shown[it.id].number && <p className="big select-all font-mono">{shown[it.id].number}</p>}
                    {shown[it.id].details && <p className="mt-1 whitespace-pre-wrap text-muted">{shown[it.id].details}</p>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Nothing here yet. Add your passport, PAN, Aadhaar, bank accounts or insurance policies.</p>
        )}
      </div>

      {adding ? (
        <form action={add} className="card grid gap-2 sm:grid-cols-2">
          <select name="kind" className="field" defaultValue="passport">
            {KINDS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <input name="title" required placeholder="Title, e.g. Nitya's passport" className="field" />
          <input name="holder" placeholder="Whose (you, your wife…)" className="field" />
          <input name="number" placeholder="Number" autoComplete="off" className="field" />
          <label className="text-xs text-muted">
            Issued
            <input name="issued_on" type="date" className="field mt-1" />
          </label>
          <label className="text-xs text-muted">
            Expires
            <input name="expires_on" type="date" className="field mt-1" />
          </label>
          <textarea name="details" rows={2} placeholder="Other details (branch, IFSC, policy cover…). No passwords, PINs or CVVs." className="field sm:col-span-2" />
          <input name="file" type="file" accept="image/*,application/pdf" className="text-sm sm:col-span-2" />
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button type="button" onClick={() => setAdding(false)} className="btn-quiet">
              Cancel
            </button>
            <button className="btn">Save to Notion</button>
          </div>
        </form>
      ) : (
        <button onClick={() => setAdding(true)} className="btn">
          Add a document
        </button>
      )}
    </div>
  );
}
