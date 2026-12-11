"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Summary, TrainingSet, TrainingState } from "@/lib/health/training";
import { resolveExercise, setLabel } from "@/lib/health/exercises";
import { appCan, inApp, onAppDictation, toApp } from "./native-bridge";
import * as A from "@/app/(app)/health/train/actions";

type Out = Awaited<ReturnType<typeof A.refresh>>;
type Draft = { weight_kg: number | null; reps: number | null; seconds: number | null };

const mmss = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const kg = (n: number | null) => (n == null ? "–" : Number.isInteger(n) ? `${n}` : n.toFixed(1));
const REST_CHOICES = [60, 90, 120, 180];

/** A short bell, made in the browser so it needs no sound file. */
function useBell() {
  const ctx = useRef<AudioContext | null>(null);
  const unlock = useCallback(() => {
    try {
      ctx.current ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      void ctx.current.resume();
    } catch {}
  }, []);
  const ring = useCallback(() => {
    const c = ctx.current;
    if (!c) return;
    for (const [i, f] of [880, 1320, 880].entries()) {
      const t = c.currentTime + i * 0.45;
      for (const [mult, vol] of [[1, 0.5], [2.76, 0.18], [5.4, 0.08]] as const) {
        const o = c.createOscillator();
        const g = c.createGain();
        o.frequency.value = f * mult;
        g.gain.setValueAtTime(vol, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 1.4);
        o.connect(g).connect(c.destination);
        o.start(t);
        o.stop(t + 1.5);
      }
    }
    navigator.vibrate?.([300, 150, 300]);
  }, []);
  return { unlock, ring };
}

export function TrainingMode({ initial }: { initial: TrainingState }) {
  const router = useRouter();
  const [st, setSt] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [finished, setFinished] = useState<Summary | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>({ weight_kg: null, reps: null, seconds: null });
  const [picker, setPicker] = useState(false);
  const [editing, setEditing] = useState<TrainingSet | null>(null);
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const [restSec, setRestSec] = useState(90);
  const [now, setNow] = useState(() => Date.now());
  const inputRef = useRef<HTMLInputElement>(null);
  const bell = useBell();
  const s = st.session;

  useEffect(() => {
    const v = Number(localStorage.getItem("haven.restSec"));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- saved choice, read after hydration
    if (REST_CHOICES.includes(v)) setRestSec(v);
  }, []);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  const apply = useCallback((o: Out) => {
    setSt(o.state);
    if (o.error) setToast(o.error);
    else if (o.reply) setToast(o.reply);
    if (o.finished !== undefined && !o.state.session) setFinished(o.finished ?? null);
  }, []);
  const call = useCallback(
    async (p: Promise<Out>) => {
      setBusy(true);
      try {
        apply(await p);
      } catch {
        setToast("That didn't save. Check your signal and try again.");
      } finally {
        setBusy(false);
      }
    },
    [apply],
  );
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // Keep the screen on and the numbers fresh while a workout runs.
  useEffect(() => {
    if (!s) return;
    toApp({ type: "awake", on: true });
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    const grab = () => void nav.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => null);
    grab();
    const onVis = () => {
      if (document.visibilityState === "visible") {
        grab();
        void A.refresh().then(apply);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      toApp({ type: "awake", on: false });
      document.removeEventListener("visibilitychange", onVis);
      void lock?.release().catch(() => null);
    };
  }, [s, apply]);

  const current = s?.current_exercise ?? null;
  const timed = current ? resolveExercise(current).timed : false;
  const lastHere = useMemo(() => [...st.sets].reverse().find((x) => x.exercise === current) ?? null, [st.sets, current]);
  const doneHere = st.sets.filter((x) => x.exercise === current).length;
  const planned = st.current?.planned;

  const inSet = !!s?.set_started_at;
  const restFrom = !inSet ? (s?.rest_started_at ? new Date(s.rest_started_at).getTime() : st.sets.length ? new Date(st.sets.at(-1)!.created_at).getTime() : null) : null;
  const restMs = restFrom ? now - restFrom : 0;
  const setMs = inSet ? now - new Date(s!.set_started_at!).getTime() : 0;
  const overdue = !!restFrom && restMs > restSec * 1000;

  // The bell in the browser (the iPhone app rings its own, even when Haven is in the background).
  const rung = useRef(0);
  useEffect(() => {
    if (!restFrom || inApp()) return;
    const due = Math.floor((restMs / 1000 - restSec) / 30) + 1; // at restSec, then every 30 s
    if (due > 0 && due > rung.current && due <= 6) {
      rung.current = due;
      bell.ring();
    }
  }, [restFrom, restMs, restSec, bell]);
  useEffect(() => {
    rung.current = 0;
  }, [restFrom]);

  const fillDraft = () => {
    if (lastHere) setDraft({ weight_kg: lastHere.weight_kg, reps: lastHere.reps, seconds: lastHere.seconds });
    else setDraft({ weight_kg: st.current?.targetWeight ?? null, reps: st.current?.targetReps ?? null, seconds: null });
  };

  const local = (patch: Partial<NonNullable<TrainingState["session"]>>) => setSt((x) => (x.session ? { ...x, session: { ...x.session, ...patch } } : x));

  async function start() {
    bell.unlock();
    await call(A.startWorkout());
  }

  async function bigButton() {
    bell.unlock();
    if (!s) return start();
    if (!inSet) {
      // Starting the next set. An unsaved set from the last one is saved as shown, so nothing is lost.
      toApp({ type: "restCancel" });
      const pending = logOpen && (draft.reps != null || draft.seconds != null) ? draft : null;
      setLogOpen(false);
      local({ set_started_at: new Date().toISOString() });
      if (pending) await call(A.logSet(pending));
      await call(A.beginSet());
      return;
    }
    // The set is over: rest starts and the logger opens.
    const secs = Math.round(setMs / 1000);
    local({ set_started_at: null, rest_started_at: new Date().toISOString() });
    if (timed) setDraft({ weight_kg: lastHere?.weight_kg ?? null, reps: null, seconds: secs });
    else fillDraft();
    setLogOpen(true);
    toApp({ type: "rest", seconds: restSec, exercise: current });
    await call(A.endSet());
  }

  async function saveDraft() {
    setLogOpen(false);
    await call(A.logSet(draft));
  }

  async function submitText(t = text) {
    const v = t.trim();
    if (!v) return;
    setText("");
    setLogOpen(false);
    await call(A.sayLog(v));
  }

  function mic() {
    bell.unlock();
    if (listening) {
      toApp({ type: "dictate", on: false });
      return;
    }
    if (appCan("dictate")) {
      onAppDictation((r) => {
        setText(r.text);
        if (r.final) {
          setListening(false);
          onAppDictation(null);
          if (r.error) setToast(r.error);
          else if (r.text.trim()) void submitText(r.text);
        }
      });
      setListening(true);
      toApp({ type: "dictate", on: true });
      return;
    }
    type Rec = { lang: string; interimResults: boolean; start: () => void; stop: () => void; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; onerror: () => void };
    const W = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
    const Ctor = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!Ctor) {
      inputRef.current?.focus(); // the keyboard's own mic works here
      return;
    }
    const rec = new Ctor();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.onresult = (e) => void submitText(Array.from(e.results).map((r) => r[0].transcript).join(" "));
    rec.onend = () => setListening(false);
    rec.onerror = () => {
      setListening(false);
      inputRef.current?.focus();
    };
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  }

  async function finish() {
    toApp({ type: "restCancel" });
    const pending = logOpen && (draft.reps != null || draft.seconds != null) ? draft : null;
    setLogOpen(false);
    if (pending) await call(A.logSet(pending));
    await call(A.finishWorkout());
  }

  // ── Finished ──
  if (finished && !s) {
    return (
      <div className="mx-auto max-w-lg">
        <h1 className="mb-1 text-2xl font-semibold">Workout done</h1>
        <p className="mb-5 text-sm text-muted">Logged and added to your progress.</p>
        <div className="grid grid-cols-3 gap-2 text-center">
          {[
            [`${finished.minutes}`, "minutes"],
            [`${finished.sets}`, "sets"],
            [`${Math.round(finished.volume_kg / 100) / 10}t`, "lifted"],
          ].map(([v, l]) => (
            <div key={l} className="card">
              <p className="text-2xl font-semibold">{v}</p>
              <p className="text-xs text-muted">{l}</p>
            </div>
          ))}
        </div>
        {finished.prs.length > 0 && (
          <div className="card mt-3 border-fitness">
            <p className="label mb-1">New bests</p>
            {finished.prs.map((p) => (
              <p key={p} className="text-sm">🏆 {p}</p>
            ))}
          </div>
        )}
        <div className="card mt-3">
          <p className="label mb-2">Sets by body part</p>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(finished.muscles)
              .sort((a, b) => b[1] - a[1])
              .map(([m, n]) => (
                <span key={m} className="chip">{m} {n}</span>
              ))}
          </div>
          {finished.avg_rest_s != null && (
            <p className="mt-3 text-sm text-muted">
              Average rest {mmss(finished.avg_rest_s * 1000)}
              {finished.long_rests ? ` · ${finished.long_rests} rest${finished.long_rests > 1 ? "s" : ""} over 2½ min` : " · no long breaks"}
            </p>
          )}
        </div>
        <button className="btn mt-5 w-full py-3" onClick={() => (setFinished(null), router.refresh())}>Done</button>
      </div>
    );
  }

  // ── Not started ──
  if (!s) {
    return (
      <div className="mx-auto max-w-lg">
        <div className="mb-4 flex items-center justify-between">
          <h1 className="text-2xl font-semibold">Training</h1>
          <Link href="/health" className="text-sm text-muted">Health</Link>
        </div>
        <p className="label mb-1">Today</p>
        <p className="mb-3 text-lg font-medium">{st.planTitle ?? "No session planned today"}</p>
        {st.plan.length > 0 && (
          <ul className="mb-5 space-y-1 text-sm">
            {st.plan.map((p) => (
              <li key={p.key + p.name} className="flex justify-between gap-3 border-b border-line py-1.5">
                <span>{p.name}</span>
                <span className="text-muted">{p.sets}×{p.reps}</span>
              </li>
            ))}
          </ul>
        )}
        <button
          onClick={start}
          disabled={busy}
          className="grid h-[28vh] min-h-40 w-full place-items-center rounded-3xl text-3xl font-semibold text-white shadow-lg active:scale-[0.99]"
          style={{ background: "var(--fitness)" }}
        >
          Start workout
        </button>
        <p className="mt-3 text-center text-xs text-muted">Big buttons for each set, a rest bell at {restSec / 60 < 2 ? `${restSec}s` : `${restSec / 60} min`}, and just say what you lifted.</p>
      </div>
    );
  }

  // ── In the workout ──
  const phaseColor = inSet ? "var(--bad)" : overdue ? "var(--bad)" : restMs > restSec * 667 ? "var(--warn)" : "var(--fitness)";
  const grouped = st.sets.reduce<{ name: string; sets: TrainingSet[] }[]>((acc, x) => {
    const g = acc.at(-1);
    if (g && g.name === x.exercise) g.sets.push(x);
    else acc.push({ name: x.exercise, sets: [x] });
    return acc;
  }, []);

  return (
    <div className="mx-auto max-w-lg select-none">
      {/* Top strip: time in the gym, water, finish */}
      <div className="mb-3 flex items-center justify-between gap-2 text-sm">
        <span suppressHydrationWarning className="tabular-nums text-muted">{mmss(now - new Date(s.started_at).getTime())} · {st.sets.length} sets</span>
        <div className="flex items-center gap-2">
          <button className="chip" disabled={busy} onClick={() => call(A.drink(250))} title="Log a glass of water">
            💧 {Math.round(st.water.ml / 100) / 10}/{Math.round(st.water.target / 100) / 10} L +
          </button>
          <button className="btn-quiet btn-sm" disabled={busy} onClick={finish}>Finish</button>
        </div>
      </div>

      {/* The exercise */}
      <button className="card mb-3 w-full text-left" onClick={() => setPicker(true)}>
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-xl font-semibold">{current ?? "Pick an exercise"}</p>
          <span className="shrink-0 text-xs text-muted">
            {planned ? `set ${Math.min(doneHere + 1, planned.sets)} of ${planned.sets} · ${planned.reps}` : `${doneHere} done`} · change
          </span>
        </div>
        {st.current?.last && <p className="mt-1 text-sm text-muted">Last time: {st.current.last.sets.join(", ")}</p>}
        {st.current?.target && <p className="mt-0.5 text-sm" style={{ color: "var(--fitness)" }}>{st.current.target}</p>}
      </button>

      {/* The clock */}
      <div className="mb-3 text-center">
        <p suppressHydrationWarning className="label" style={{ color: phaseColor }}>{inSet ? "Set" : restFrom ? (overdue ? "Rest over: go" : "Rest") : "Ready"}</p>
        <p suppressHydrationWarning className={`text-7xl font-semibold tabular-nums ${overdue ? "animate-pulse" : ""}`} style={{ color: phaseColor }}>
          {inSet ? mmss(setMs) : restFrom ? mmss(restMs) : "0:00"}
        </p>
        {!inSet && (
          <div className="mt-1 flex justify-center gap-1">
            {REST_CHOICES.map((r) => (
              <button
                key={r}
                className={`rounded-full px-2 py-0.5 text-[11px] ${r === restSec ? "bg-ink text-bg" : "text-muted"}`}
                onClick={() => {
                  setRestSec(r);
                  localStorage.setItem("haven.restSec", String(r));
                  if (restFrom) toApp({ type: "rest", seconds: Math.max(5, r - Math.floor(restMs / 1000)), exercise: current });
                }}
              >
                {r < 120 ? `${r}s` : `${r / 60}m`}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* The giant button */}
      <button
        onClick={bigButton}
        disabled={!current}
        className="mb-3 grid h-[26vh] min-h-36 w-full place-items-center rounded-3xl text-4xl font-bold text-white shadow-lg transition active:scale-[0.98] disabled:opacity-40"
        style={{ background: inSet ? "var(--bad)" : "var(--fitness)" }}
      >
        {inSet ? "Done" : "Start set"}
      </button>

      {/* Log the set just done */}
      {logOpen && !inSet && (
        <div className="card mb-3">
          <p className="label mb-2">How did that set go?</p>
          <div className="grid grid-cols-2 gap-3">
            {timed ? (
              <Stepper label="seconds" value={draft.seconds} step={5} onChange={(v) => setDraft({ ...draft, seconds: v })} />
            ) : (
              <Stepper label="kg" value={draft.weight_kg} step={(draft.weight_kg ?? 0) < 15 ? 1 : 2.5} onChange={(v) => setDraft({ ...draft, weight_kg: v })} />
            )}
            {timed ? (
              <Stepper label="kg (optional)" value={draft.weight_kg} step={2.5} onChange={(v) => setDraft({ ...draft, weight_kg: v })} />
            ) : (
              <Stepper label="reps" value={draft.reps} step={1} onChange={(v) => setDraft({ ...draft, reps: v })} />
            )}
          </div>
          <button className="btn mt-3 w-full py-3 text-base" disabled={busy || (draft.reps == null && draft.seconds == null)} onClick={saveDraft}>
            Log {timed ? `${draft.seconds ?? 0}s` : `${kg(draft.weight_kg)} kg × ${draft.reps ?? "?"}`}
          </button>
        </div>
      )}

      {/* Or say it */}
      <form
        className="mb-4 flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submitText();
        }}
      >
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={listening ? "Listening…" : "Say or type: “50 for 10, 10, 9”, “switch to face pulls”"}
          className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 py-3 text-sm outline-none"
          enterKeyHint="send"
        />
        <button
          type="button"
          onClick={mic}
          aria-label={listening ? "Stop" : "Speak"}
          className="grid h-12 w-12 shrink-0 place-items-center rounded-full text-xl text-white"
          style={{ background: listening ? "var(--bad)" : "var(--ink)" }}
        >
          {listening ? "■" : "🎙"}
        </button>
      </form>

      {toast && <p className="fixed inset-x-4 bottom-24 z-40 mx-auto max-w-md rounded-xl bg-ink px-4 py-3 text-center text-sm text-bg shadow-lg">{toast}</p>}

      {/* Today's sets */}
      {grouped.length > 0 && (
        <div className="card">
          <p className="label mb-2">This workout</p>
          {grouped.map((g, i) => (
            <div key={i} className="border-b border-line py-2 last:border-0">
              <p className="text-sm font-medium">{g.name}</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {g.sets.map((x) => (
                  <button key={x.id} className="chip tabular-nums" onClick={() => setEditing(x)}>
                    {setLabel(x)}
                    {x.rest_before_s != null && x.rest_before_s > 150 ? " ⏱" : ""}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {picker && (
        <Sheet onClose={() => setPicker(false)} title="Which exercise?">
          <div className="space-y-1">
            {st.plan.map((p) => {
              const n = st.sets.filter((x) => x.exercise === p.name).length;
              return (
                <button
                  key={p.key + p.name}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-3 text-left ${p.name === current ? "bg-hover" : ""}`}
                  onClick={() => {
                    setPicker(false);
                    setLogOpen(false);
                    local({ current_exercise: p.name });
                    void call(A.pickExercise(p.name));
                  }}
                >
                  <span>{p.name}</span>
                  <span className="text-xs text-muted">{n ? `${n}/${p.sets} done` : `${p.sets}×${p.reps}`}</span>
                </button>
              );
            })}
          </div>
          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const v = String(new FormData(e.currentTarget).get("x") ?? "").trim();
              if (!v) return;
              setPicker(false);
              setLogOpen(false);
              void call(A.pickExercise(v));
            }}
          >
            <input name="x" placeholder="Something else…" className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 py-2.5 text-sm outline-none" />
            <button className="btn">Go</button>
          </form>
        </Sheet>
      )}

      {editing && (
        <EditSet
          set={editing}
          onClose={() => setEditing(null)}
          onSave={(p) => {
            setEditing(null);
            void call(A.editSet(editing.id, p));
          }}
          onDelete={() => {
            setEditing(null);
            void call(A.removeSet(editing.id));
          }}
        />
      )}
    </div>
  );
}

function Stepper({ label, value, step, onChange }: { label: string; value: number | null; step: number; onChange: (v: number | null) => void }) {
  const v = value ?? 0;
  const set = (n: number) => onChange(Math.max(0, Math.round(n * 10) / 10));
  return (
    <div className="flex flex-col items-center">
      <div className="flex w-full items-center justify-between gap-1">
        <button type="button" className="grid h-14 w-14 place-items-center rounded-2xl bg-surface text-3xl" onClick={() => set(v - step)}>−</button>
        <input
          inputMode="decimal"
          value={value ?? ""}
          onChange={(e) => {
            const n = Number(e.target.value.replace(",", "."));
            onChange(e.target.value === "" ? null : Number.isFinite(n) ? n : value);
          }}
          className="w-16 bg-transparent text-center text-3xl font-semibold tabular-nums outline-none"
        />
        <button type="button" className="grid h-14 w-14 place-items-center rounded-2xl bg-surface text-3xl" onClick={() => set(v + step)}>+</button>
      </div>
      <span className="mt-1 text-xs text-muted">{label}</span>
    </div>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={onClose}>
      <div className="max-h-[80dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-raised p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <p className="font-semibold">{title}</p>
          <button className="text-sm text-muted" onClick={onClose}>Close</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function EditSet({ set, onClose, onSave, onDelete }: { set: TrainingSet; onClose: () => void; onSave: (p: Draft) => void; onDelete: () => void }) {
  const [d, setD] = useState<Draft>({ weight_kg: set.weight_kg, reps: set.reps, seconds: set.seconds });
  return (
    <Sheet title={`Fix ${set.exercise}`} onClose={onClose}>
      <div className="grid grid-cols-2 gap-3">
        {set.seconds != null ? (
          <Stepper label="seconds" value={d.seconds} step={5} onChange={(v) => setD({ ...d, seconds: v })} />
        ) : (
          <Stepper label="kg" value={d.weight_kg} step={(d.weight_kg ?? 0) < 15 ? 1 : 2.5} onChange={(v) => setD({ ...d, weight_kg: v })} />
        )}
        {set.seconds != null ? (
          <Stepper label="kg" value={d.weight_kg} step={2.5} onChange={(v) => setD({ ...d, weight_kg: v })} />
        ) : (
          <Stepper label="reps" value={d.reps} step={1} onChange={(v) => setD({ ...d, reps: v })} />
        )}
      </div>
      <div className="mt-4 flex gap-2">
        <button className="btn flex-1 py-3" onClick={() => onSave(d)}>Save</button>
        <button className="btn-quiet py-3 text-bad" onClick={onDelete}>Delete</button>
      </div>
    </Sheet>
  );
}
