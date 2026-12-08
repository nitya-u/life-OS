"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { parseEmailList } from "@/lib/outbound/recipients";

export type Draft = { id: string; channel: string; to_label: string; to_emails?: string[] | null; cc_emails?: string[] | null; body: string; created_at: string };

const CHANNEL: Record<string, string> = { email: "Email", slack: "Slack", clickup_comment: "ClickUp comment", whatsapp_link: "WhatsApp" };

/** Martha's outgoing drafts: edit, then send or discard with one tap. */
export function Drafts({ drafts }: { drafts: Draft[] }) {
  const focus = useSearchParams().get("approve");
  return (
    <ul className="space-y-3">
      {drafts.map((d) => (
        <DraftRow key={d.id} draft={d} focused={d.id === focus} />
      ))}
    </ul>
  );
}

function DraftRow({ draft, focused }: { draft: Draft; focused: boolean }) {
  const [body, setBody] = useState(draft.body);
  const editable = draft.channel === "email" && !!draft.to_emails?.length;
  const [to, setTo] = useState<string[]>(draft.to_emails ?? []);
  const [cc, setCc] = useState<string[]>(draft.cc_emails ?? []);
  const [state, setState] = useState<"idle" | "sending" | "sent" | "discarded" | "error">("idle");
  const [err, setErr] = useState("");
  const ref = useRef<HTMLLIElement>(null);
  const router = useRouter();
  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focused]);

  async function act(action: "send" | "discard") {
    setState("sending");
    const r = await fetch(`/api/outbound/${draft.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(editable ? { action, body, to, cc } : { action, body }) });
    const j = (await r.json().catch(() => ({}))) as { status?: string; error?: string; link?: string };
    if (!r.ok || j.status === "failed") {
      setErr(j.error ?? "Couldn't send");
      setState("error");
      return;
    }
    if (j.link && !window.open(j.link, "_blank")) window.location.href = j.link;
    setState(action === "send" ? "sent" : "discarded");
    router.refresh();
  }

  if (state === "sent" || state === "discarded") return <li className="text-sm text-muted">{state === "sent" ? `Sent to ${editable ? [...to, ...cc].join(", ") : draft.to_label}.` : "Discarded."}</li>;
  return (
    <li ref={ref} className={`rounded-lg border p-3 ${focused ? "border-ink" : "border-line"}`}>
      {editable ? (
        <div className="space-y-1 text-xs">
          <p className="text-muted">{CHANNEL[draft.channel]} · reply to everyone on the thread</p>
          <RecipientLine label="To" list={to} onChange={setTo} />
          <RecipientLine label="Cc" list={cc} onChange={setCc} />
        </div>
      ) : (
        <p className="text-xs text-muted">
          {CHANNEL[draft.channel] ?? draft.channel} to <span className="text-ink">{draft.to_label}</span>
        </p>
      )}
      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={Math.min(8, Math.max(3, body.split("\n").length + 1))} className="field mt-2 text-sm" />
      {state === "error" && <p className="mt-1 text-xs text-bad">{err}</p>}
      <div className="mt-2 flex justify-end gap-2">
        <button onClick={() => act("discard")} disabled={state === "sending"} className="btn-quiet btn-sm">
          Discard
        </button>
        <button onClick={() => act("send")} disabled={state === "sending" || (editable && !to.length)} className="btn btn-sm">
          {state === "sending" ? "Sending…" : draft.channel === "whatsapp_link" ? "Open WhatsApp" : "Send"}
        </button>
      </div>
    </li>
  );
}

/** One recipient row: each address is a chip you can remove; type to add more (Enter, comma or space). */
function RecipientLine({ label, list, onChange }: { label: string; list: string[]; onChange: (l: string[]) => void }) {
  const [text, setText] = useState("");
  function add(raw: string) {
    const found = parseEmailList(raw).filter((e) => !list.includes(e));
    if (found.length) onChange([...list, ...found]);
    setText("");
  }
  return (
    <div className="flex flex-wrap items-center gap-1">
      <span className="w-6 text-muted">{label}</span>
      {list.map((e) => (
        <span key={e} className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-ink">
          {e}
          <button type="button" aria-label={`Remove ${e}`} onClick={() => onChange(list.filter((x) => x !== e))} className="text-muted hover:text-ink">
            ×
          </button>
        </span>
      ))}
      <input
        value={text}
        onChange={(e) => (/[,;\s]$/.test(e.target.value) ? add(e.target.value) : setText(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            add(text);
          }
        }}
        onBlur={() => text && add(text)}
        placeholder="add email"
        className="min-w-24 flex-1 bg-transparent px-1 py-0.5 outline-none placeholder:text-muted"
      />
    </div>
  );
}
