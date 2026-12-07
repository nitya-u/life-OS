import { Suspense } from "react";
import { Loading } from "@/components/Loading";
import { PageHeader, Section, Empty } from "@/components/ui/Page";
import { Bar } from "@/components/ui/Ring";
import { Submit } from "@/components/ui/Submit";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { activeQuests, compass, db, type Quest } from "@/lib/life/data";
import { LANE_LABEL, LANE_SHORT, LANES } from "@/lib/life/lanes";
import { money } from "@/lib/life/format";
import { fmtDay } from "@/lib/time";
import { saveCompass, saveQuest, setAreaStatus, setQuestProgress, setQuestStatus, toggleQuestStep } from "../life-actions";

const LIGHTS = [
  ["green", "var(--good)"],
  ["amber", "var(--warn)"],
  ["red", "var(--bad)"],
] as const;

function QuestForm({ q }: { q?: Quest }) {
  return (
    <form action={saveQuest} className="grid gap-2 sm:grid-cols-2">
      {q && <input type="hidden" name="id" value={q.id} />}
      <input name="title" defaultValue={q?.title} required placeholder="Quest, e.g. Grow Aeries to 3 retainers" className="field sm:col-span-2" />
      <input name="goal" defaultValue={q?.goal ?? ""} placeholder="Measurable goal" className="field" />
      <select name="lane" defaultValue={q?.lane ?? "goal"} className="field">
        {LANES.map((l) => (
          <option key={l} value={l}>
            {LANE_LABEL[l]}
          </option>
        ))}
      </select>
      <input name="system" defaultValue={q?.system ?? ""} placeholder="Weekly habit, e.g. 2 sales calls every Tuesday" className="field" />
      <input name="weekly_hours" defaultValue={q?.weekly_hours ?? ""} inputMode="decimal" placeholder="Hours per week" className="field" />
      <textarea name="plan" defaultValue={q?.plan.map((p) => p.step).join("\n")} placeholder="Plan steps, one per line" rows={3} className="field sm:col-span-2" />
      <input name="why" defaultValue={q?.why ?? ""} placeholder="Why it matters" className="field" />
      <input name="ends_on" type="date" defaultValue={q?.ends_on ?? ""} className="field" />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="raises_income" defaultChecked={q?.raises_income} /> Raises income
      </label>
      <div className="sm:text-right">
        <Submit>{q ? "Save quest" : "Add quest"}</Submit>
      </div>
    </form>
  );
}

async function GoalsContent() {
  const d = await db();
  const [c, quests, { data: areas }] = await Promise.all([compass(d), activeQuests(d), d.from("life_areas").select("slug, name, kind, status, status_note").order("sort")]);
  const started = c?.onboarding_step && c.onboarding_step !== "not_started";

  return (
    <>
      <PageHeader
        title="Goals"
        sub="Your compass, how each part of life feels, and the 3 to 5 quests for this quarter."
        right={
          <OpenMartha className="btn" mode="discovery" send prompt={started ? "Let's continue goal discovery where we left off." : "Let's do goal discovery."}>
            {started ? "Continue with Martha" : "Start goal discovery"}
          </OpenMartha>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="space-y-4">
          <Section title="Quests · next 90 days">
            {quests.length ? (
              <ul className="space-y-5">
                {quests.map((q) => (
                  <li key={q.id} id={`q-${q.id}`} className={`lane-${q.lane} ${q.status === "paused" ? "opacity-60" : ""}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="flex items-center gap-2 font-medium">
                          <span className="dot lane-dot" /> {q.title}
                        </p>
                        <p className="mt-0.5 text-xs text-muted">
                          {[LANE_SHORT[q.lane], q.goal, q.raises_income ? "raises income" : null, q.weekly_hours ? `${q.weekly_hours}h/week` : null, q.ends_on ? `ends ${fmtDay(q.ends_on)}` : null].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <span className="big text-2xl">{q.progress}%</span>
                    </div>
                    <Bar value={q.progress} color="var(--lane)" className="mt-2" />
                    {q.system && <p className="mt-2 text-sm text-muted">Habit: {q.system}</p>}
                    {q.plan.length > 0 && (
                      <ul className="mt-2 space-y-1">
                        {q.plan.map((p, i) => (
                          <li key={i}>
                            <form action={toggleQuestStep.bind(null, q.id, i)}>
                              <button className="flex items-center gap-2 text-left text-sm">
                                <span className={`grid h-4 w-4 place-items-center rounded border ${p.done ? "border-good bg-good text-bg" : "border-faint"}`}>{p.done ? "✓" : ""}</span>
                                <span className={p.done ? "text-muted line-through" : ""}>{p.step}</span>
                              </button>
                            </form>
                          </li>
                        ))}
                      </ul>
                    )}
                    <details className="mt-2">
                      <summary className="cursor-pointer text-xs text-muted">Edit</summary>
                      <div className="mt-2 space-y-2">
                        <form action={setQuestProgress.bind(null, q.id)} className="flex items-center gap-2">
                          <input name="progress" type="range" min={0} max={100} defaultValue={q.progress} className="flex-1 accent-current" aria-label="Progress" />
                          <Submit className="btn-quiet btn-sm">Set progress</Submit>
                        </form>
                        <QuestForm q={q} />
                        <div className="flex gap-2">
                          <form action={setQuestStatus.bind(null, q.id, q.status === "paused" ? "active" : "paused")}>
                            <button className="btn-quiet btn-sm">{q.status === "paused" ? "Resume" : "Pause"}</button>
                          </form>
                          <form action={setQuestStatus.bind(null, q.id, "done")}>
                            <button className="btn-quiet btn-sm">Mark achieved</button>
                          </form>
                          <form action={setQuestStatus.bind(null, q.id, "dropped")}>
                            <button className="btn-quiet btn-sm">Drop</button>
                          </form>
                        </div>
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>No quests yet. Martha will help you pick them in goal discovery, or add one below.</Empty>
            )}
            {quests.length < 5 && (
              <details className="mt-4 border-t border-line pt-3">
                <summary className="cursor-pointer text-sm text-muted">Add a quest yourself</summary>
                <div className="mt-3">
                  <QuestForm />
                </div>
              </details>
            )}
          </Section>
        </div>

        <div className="space-y-4">
          <Section title="How each area feels">
            <ul>
              {(areas ?? []).map((a) => (
                <li key={a.slug} className="row">
                  <span className="min-w-0 flex-1 truncate text-sm">{a.name}</span>
                  <div className="flex gap-1.5">
                    {LIGHTS.map(([s, col]) => (
                      <form key={s} action={setAreaStatus.bind(null, a.slug, s)}>
                        <button aria-label={`${a.name}: ${s}`} aria-pressed={a.status === s} className="h-5 w-5 rounded-full border border-line" style={{ background: a.status === s ? col : "transparent" }} />
                      </form>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </Section>

          <Section title="Compass">
            {c?.values_text || c?.this_year || c?.future_sketch ? (
              <dl className="space-y-3 text-sm">
                {c.values_text && (
                  <div>
                    <dt className="label">What matters</dt>
                    <dd className="mt-0.5 whitespace-pre-wrap">{c.values_text}</dd>
                  </div>
                )}
                {c.this_year && (
                  <div>
                    <dt className="label">A great year</dt>
                    <dd className="mt-0.5 whitespace-pre-wrap">{c.this_year}</dd>
                  </div>
                )}
                {c.future_sketch && (
                  <div>
                    <dt className="label">5 to 10 years</dt>
                    <dd className="mt-0.5 whitespace-pre-wrap">{c.future_sketch}</dd>
                  </div>
                )}
                {c.income_target_monthly && (
                  <div>
                    <dt className="label">Monthly income target</dt>
                    <dd className="big mt-0.5 text-lg">{money(Number(c.income_target_monthly), c.income_currency ?? "INR")}</dd>
                  </div>
                )}
              </dl>
            ) : (
              <Empty>Martha fills this in with you during goal discovery.</Empty>
            )}
            <details className="mt-3">
              <summary className="cursor-pointer text-xs text-muted">Edit compass</summary>
              <form action={saveCompass} className="mt-2 grid gap-2">
                <textarea name="values_text" defaultValue={c?.values_text ?? ""} rows={3} placeholder="What matters to you" className="field" />
                <textarea name="this_year" defaultValue={c?.this_year ?? ""} rows={2} placeholder="What a great year looks like" className="field" />
                <textarea name="future_sketch" defaultValue={c?.future_sketch ?? ""} rows={2} placeholder="Life in 5 to 10 years" className="field" />
                <input name="income_target_monthly" defaultValue={c?.income_target_monthly ?? ""} inputMode="decimal" placeholder="Monthly personal income target (₹)" className="field" />
                <Submit>Save compass</Submit>
              </form>
            </details>
          </Section>
        </div>
      </div>
    </>
  );
}

export default function GoalsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <GoalsContent />
    </Suspense>
  );
}
