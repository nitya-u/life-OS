"use client";
/**
 * Small action controls for the Home dashboard, so Nitya can act without leaving the page:
 * one-tap icon buttons, little pop-over forms, and an optimistic water tracker.
 */
import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { WaterGlasses } from "./viz";

type Result = void | { ok: boolean; message: string };

/** A quiet square icon button that runs one server action. */
export function IconAction({ action, label, children, tone, className = "" }: { action: () => Promise<Result>; label: string; children: React.ReactNode; tone?: string; className?: string }) {
  const [pending, start] = useTransition();
  const [okFlash, setOk] = useState(false);
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={pending}
      onClick={() =>
        start(async () => {
          await action();
          setOk(true);
          setTimeout(() => setOk(false), 1200);
        })
      }
      className={`grid h-6 w-6 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-hover hover:text-ink disabled:opacity-50 ${className}`}
      style={tone ? { color: okFlash ? "var(--good)" : undefined } : okFlash ? { color: "var(--good)" } : undefined}
    >
      {pending ? <Spinner /> : okFlash ? <Tick /> : children}
    </button>
  );
}

export type Field = { name: string; placeholder: string; type?: "text" | "number" | "date"; width?: string; required?: boolean; defaultValue?: string; options?: { value: string; label: string }[] };

/**
 * An icon that opens a small form under it. Submits to a server action, closes, and shows
 * the action's message (if it returns one) for a moment.
 */
export function PopForm({ label, icon, action, fields, submit = "Save", align = "right", wide = false, button }: { label: string; icon: React.ReactNode; action: (f: FormData) => Promise<Result>; fields: Field[]; submit?: string; align?: "left" | "right"; wide?: boolean; button?: "icon" | "chip" }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLFormElement>(null);
  const [pos, setPos] = useState<{ top: number; left?: number; right?: number } | null>(null);
  // Cards scroll inside (bento), so the form renders in a portal, fixed under the button.
  const place = () => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    setPos(align === "right" ? { top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) } : { top: r.bottom + 6, left: Math.max(8, r.left) });
  };
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (box.current?.contains(t) || panel.current?.contains(t)) return;
      setOpen(false);
    };
    const onScroll = () => setOpen(false);
    window.addEventListener("scroll", onScroll, true);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 3500);
    return () => clearTimeout(t);
  }, [note]);
  return (
    <div ref={box} className="relative">
      {button === "chip" ? (
        <button type="button" onClick={() => {
            place();
            setOpen((o) => !o);
          }} className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-line px-2 text-xs text-muted hover:bg-hover hover:text-ink">
          {icon}
          {label}
        </button>
      ) : (
        <button type="button" title={label} aria-label={label} onClick={() => {
            place();
            setOpen((o) => !o);
          }} className={`grid h-6 w-6 place-items-center rounded-md transition-colors hover:bg-hover hover:text-ink ${open ? "bg-hover text-ink" : "text-muted"}`}>
          {pending ? <Spinner /> : icon}
        </button>
      )}
      {note &&
        pos &&
        createPortal(
          <span style={{ position: "fixed", top: pos.top, left: pos.left, right: pos.right }} className="z-50 whitespace-nowrap rounded-md bg-raised px-2 py-1 text-[11px] text-good shadow-lg ring-1 ring-line">
            {note}
          </span>,
          document.body,
        )}
      {open && pos && createPortal(
        <form
          ref={panel}
          style={{ position: "fixed", top: pos.top, left: pos.left, right: pos.right }}
          className={`z-50 flex flex-col gap-2 rounded-xl border border-line bg-raised p-2.5 shadow-xl ${wide ? "w-80" : "w-64"}`}
          action={(f) =>
            start(async () => {
              const r = await action(f);
              setOpen(false);
              setNote(r && typeof r === "object" ? r.message : "Saved");
            })
          }
        >
          <p className="text-[11px] font-medium text-muted">{label}</p>
          {fields.map((f, i) =>
            f.options ? (
              <select key={f.name} name={f.name} defaultValue={f.defaultValue} className="field h-8 py-0 text-xs">
                {f.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              <input key={f.name} name={f.name} type={f.type ?? "text"} placeholder={f.placeholder} required={f.required} defaultValue={f.defaultValue} autoFocus={i === 0} inputMode={f.type === "number" ? "decimal" : undefined} className="field h-8 py-0 text-xs" />
            ),
          )}
          <button disabled={pending} className="btn btn-sm self-end">
            {pending ? "Saving…" : submit}
          </button>
        </form>,
        document.body,
      )}
    </div>
  );
}

/** Water: tap the next empty glass or a chip to log; undo removes the last entry. Updates instantly. */
export function WaterQuick({ ml, goalMl, add, undo }: { ml: number; goalMl: number; add: (ml: number) => Promise<void>; undo: () => Promise<void> }) {
  const [shown, bump] = useOptimistic(ml, (cur, d: number) => Math.max(0, cur + d));
  const [, start] = useTransition();
  const log = (d: number) =>
    start(async () => {
      bump(d);
      await add(d);
    });
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between text-xs">
        <span className="text-muted">Water</span>
        <span className="tabular-nums">
          {(shown / 1000).toFixed(2).replace(/0$/, "")} <span className="text-muted">/ {(goalMl / 1000).toFixed(1)} L</span>
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => log(250)} title="Add a glass (250 ml)" className="rounded-md p-0.5 hover:bg-hover">
          <WaterGlasses ml={shown} goalMl={goalMl} />
        </button>
        <div className="ml-auto flex items-center gap-1">
          {[250, 500].map((v) => (
            <button key={v} type="button" onClick={() => log(v)} className="h-6 rounded-md border border-line px-1.5 text-[11px] text-muted hover:bg-hover hover:text-ink">
              +{v === 250 ? "glass" : "bottle"}
            </button>
          ))}
          <button
            type="button"
            title="Undo last"
            aria-label="Undo last water"
            onClick={() =>
              start(async () => {
                bump(-250);
                await undo();
              })
            }
            className="grid h-6 w-6 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 14 4 9l5-5" />
              <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}

function Spinner() {
  return <span className="inline-block h-3 w-3 animate-spin rounded-full border-[1.5px] border-current border-t-transparent" />;
}
function Tick() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m5 12 5 5 9-10" />
    </svg>
  );
}
