import { Suspense } from "react";
import Link from "next/link";
import { Loading } from "@/components/Loading";
import { PageHeader, Section, Empty } from "@/components/ui/Page";
import { Bar } from "@/components/ui/Ring";
import { Submit } from "@/components/ui/Submit";
import { OpenMartha } from "@/components/martha/OpenMartha";
import { AskBar } from "@/components/martha/AskBar";
import { PhotoForm } from "@/components/health/PhotoForm";
import { PushToggle } from "@/components/health/PushToggle";
import { WaterPrompt } from "@/components/health/WaterPrompt";
import { Markdown } from "@/components/health/Markdown";
import { Trend } from "@/components/health/Trend";
import { Delta, Dial, RecoveryBars, SleepBars, Spark, StrainGauge, pickToday, recoveryBand, sleepBand, strainWord } from "@/components/health/Vitals";
import { healthDays } from "@/lib/life/data";
import { adminClient } from "@/lib/supabase/admin";
import { currentOwner } from "@/lib/supabase/server";
import { addDays, dayLabel, weekStartIST, ymdIST } from "@/lib/life/format";
import { fmtTime } from "@/lib/time";
import { dayStats, dayBounds, getProfile, isGym, isSport, trainingCounts, weightSeries } from "@/lib/health/stats";
import { addWater, addProgressPhoto, deleteMeal, deleteProgressPhoto, logMeal, reviewWeekNow, undoWater, toggleWaterReminders } from "./actions";

const DOW = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const L = (ml: number) => `${Math.round(ml / 100) / 10}`;

async function HealthContent() {
  if (!(await currentOwner())) return null;
  const d = adminClient();
  const today = ymdIST();
  const ws = weekStartIST();
  const { start, end } = dayBounds(today);
  const [vitals, profile, week, weights, { data: meals }, { data: plans }, { data: review }, { data: photos }, { data: subs }] = await Promise.all([
    healthDays(d, 7),
    getProfile(d),
    dayStats(d, ws, addDays(ws, 6)),
    weightSeries(d, 365),
    d.from("meals").select("id, eaten_at, description, est_calories, protein_g, carbs_g, fat_g").gte("eaten_at", start).lt("eaten_at", end).order("eaten_at"),
    d.from("health_plans").select("kind, title, body, days, reason, created_at").eq("active", true),
    d.from("health_reviews").select("week_start, summary, suggestions, stats").order("week_start", { ascending: false }).limit(1).maybeSingle(),
    d.from("progress_photos").select("id, taken_on, pose, path, weight_kg").order("taken_on", { ascending: true }),
    d.from("push_subscriptions").select("id").limit(1),
  ]);
  const { data: activeTraining } = await d.from("training_sessions").select("id").eq("status", "active").maybeSingle();
  const t = week.find((x) => x.day === today) ?? week.at(-1)!;
  // Same rule as Home and Martha's brief: today's Whoop record only.
  const vit = pickToday(vitals, today);
  const lastWhoop = vit.scored;
  const band = recoveryBand(lastWhoop?.recovery_pct);
  const sBand = sleepBand(lastWhoop?.sleep_performance_pct);
  const strain = vit.row?.day_strain ?? null;
  const workoutPlan = plans?.find((p) => p.kind === "workout");
  const dietPlan = plans?.find((p) => p.kind === "diet");
  const dow = DOW[(new Date(`${today}T12:00:00+05:30`).getUTCDay() + 6) % 7];
  const todaySession = (workoutPlan?.days as Record<string, string> | undefined)?.[dow];
  const counts = trainingCounts(week.filter((x) => x.day <= today));
  const goalGym = profile.training_days.gym ?? 4;
  const goalSport = profile.training_days.sport ?? 2;
  const kcalTarget = profile.calories_kcal ?? 2200;
  const proteinTarget = profile.protein_g ?? 120;
  const wts = weights.filter((w) => w.weight_kg != null) as { measured_on: string; weight_kg: number; body_fat_pct: number | null }[];
  const latestW = wts.at(-1);
  const firstW = wts[0];
  const fats = weights.filter((w) => w.body_fat_pct != null);
  const signed = photos?.length ? (await d.storage.from("progress-photos").createSignedUrls(photos.map((p) => p.path), 3600)).data ?? [] : [];
  const url = (path: string) => signed.find((s) => s.path === path)?.signedUrl ?? null;
  const firstPhoto = photos?.[0];
  const lastPhoto = photos && photos.length > 1 ? photos.at(-1) : null;
  const weekMaxKcal = Math.max(kcalTarget, ...week.map((x) => Math.max(x.kcal_in, x.kcal_burned ?? 0)));

  return (
    <>
      {/* Goals change about once a month (Nitya, 12 Dec): the summary and its buttons live at the bottom. */}
      <PageHeader title="Health" />

      <Suspense>
        <WaterPrompt />
      </Suspense>

      {!profile.confirmed_at && (
        <section className="card mb-4 border-fitness">
          <p className="text-sm">
            I haven&apos;t asked you about your fitness goals yet. Your old notes say: <span className="text-muted">{profile.goal_summary ?? "nothing yet"}</span>
          </p>
          <p className="mt-1 text-sm">Shall we confirm them? Then I&apos;ll set your calories, protein and water, and write your workout and diet plans.</p>
          <OpenMartha className="btn mt-3" mode="health" send prompt="Let's set my fitness goals and make my workout and diet plans.">
            Talk it through with Martha
          </OpenMartha>
        </section>
      )}

      {/* Body today: three dials, then 7-day trends */}
      <section className="card mb-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="label">Body today</h2>
          <span className="text-[11px] text-muted">{vit.row ? "From Whoop" : "Waiting for Whoop"}{!lastWhoop && vit.lastScored ? ` · last scored ${dayLabel(vit.lastScored.day, { weekday: "short" })}: ${vit.lastScored.recovery_pct}%` : ""}</span>
        </div>
        <div className="grid grid-cols-3 gap-2 sm:gap-6">
          <div className="flex flex-col items-center gap-2 text-center">
            <Dial value={lastWhoop?.recovery_pct ?? null} color={band.color} size={128} stroke={11} unit="%" label="Recovery" caption="recovery" />
            <p className="text-sm font-medium" style={{ color: band.color }}>{lastWhoop ? band.word : "Not scored yet"}</p>
            <p className="text-[11px] text-muted">
              RHR {lastWhoop?.resting_hr ?? "—"} · HRV {lastWhoop?.hrv_ms ? Math.round(lastWhoop.hrv_ms) : "—"} ms
            </p>
          </div>
          <div className="flex flex-col items-center gap-2 text-center">
            <StrainGauge value={strain} size={128} stroke={11} />
            <p className="text-sm font-medium">Strain</p>
            <p className="text-[11px] text-muted">{strain != null ? `${strainWord(strain)} day so far · 0–21` : "0–21 scale"}</p>
          </div>
          <div className="flex flex-col items-center gap-2 text-center">
            <Dial
              value={lastWhoop?.sleep_performance_pct ?? null}
              color="var(--sleep)"
              size={128}
              stroke={11}
              label="Sleep performance"
              center={lastWhoop?.sleep_hours != null ? `${lastWhoop.sleep_hours}h` : undefined}
              caption={lastWhoop?.sleep_need_hours ? `of ${lastWhoop.sleep_need_hours}h need` : "sleep"}
            />
            <p className="text-sm font-medium">
              Sleep{lastWhoop?.sleep_performance_pct != null && <span className="font-normal text-muted"> · {lastWhoop.sleep_performance_pct}%</span>}
            </p>
            <p className="text-[11px]" style={{ color: lastWhoop?.sleep_performance_pct != null ? sBand.color : "var(--muted)" }}>{lastWhoop?.sleep_performance_pct != null ? sBand.word : "—"}</p>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-4 border-t border-line pt-4 lg:grid-cols-4">
          <div>
            <p className="label mb-2">Recovery · 7 days</p>
            <RecoveryBars days={vitals} today={today} height={44} />
          </div>
          <div>
            <p className="label mb-2">Sleep vs need · 7 nights</p>
            <SleepBars days={vitals} today={today} height={44} />
          </div>
          <div>
            <div className="mb-1 flex items-baseline justify-between gap-1">
              <p className="label">HRV</p>
              <Delta days={vitals} pick={(x) => x.hrv_ms} better="up" unit=" ms" />
            </div>
            <Spark days={vitals} pick={(x) => x.hrv_ms} color="var(--good)" height={44} unit=" ms" />
            <p className="mt-1 text-[10px] text-faint">Higher is better · dashed line is your 7-day average</p>
          </div>
          <div>
            <div className="mb-1 flex items-baseline justify-between gap-1">
              <p className="label">Resting heart rate</p>
              <Delta days={vitals} pick={(x) => x.resting_hr} better="down" unit=" bpm" />
            </div>
            <Spark days={vitals} pick={(x) => x.resting_hr} color="var(--family)" height={44} unit=" bpm" />
            <p className="mt-1 text-[10px] text-faint">Lower is better</p>
          </div>
        </div>
      </section>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {/* Today: the planned session and the week's training */}
        <section className="card flex flex-col gap-4">
          <div>
            <p className="label mb-1">Today&apos;s training</p>
            {t.workouts.length ? (
              <p className="text-sm">Done: {t.workouts.map((w) => `${w.kind}${w.minutes ? ` ${w.minutes} min` : ""}`).join(", ")}</p>
            ) : todaySession ? (
              <p className="text-sm">{todaySession}</p>
            ) : (
              <p className="text-sm text-muted">{workoutPlan ? "Rest day." : "No plan yet: ask Martha for one."}</p>
            )}
            {lastWhoop?.recovery_pct != null && lastWhoop.recovery_pct < 34 && !t.workouts.length && <p className="mt-1 text-xs text-warn">Low recovery: keep it light today (mobility or a walk).</p>}
            <Link href="/health/train" className="btn mt-3 inline-flex w-full justify-center py-2.5" style={{ background: "var(--fitness)" }}>
              {activeTraining ? "Back to your workout" : "Start workout"}
            </Link>
          </div>
          <div>
            <p className="label mb-2">This week · gym {counts.gym}/{goalGym} · sport {counts.sport}/{goalSport}</p>
            <div className="grid grid-cols-7 gap-1 text-center">
              {week.map((x) => {
                const g = x.workouts.some((w) => isGym(w.kind));
                const s = x.workouts.some((w) => isSport(w.kind));
                const any = x.workouts.length > 0;
                return (
                  <div key={x.day} className={x.day === today ? "font-semibold" : x.day > today ? "opacity-40" : ""}>
                    <div className="mx-auto grid h-7 w-7 place-items-center rounded-full text-[11px]" style={{ background: any ? "var(--fitness)" : "var(--line)", color: any ? "white" : "var(--muted)" }}>
                      {g ? "G" : s ? "S" : any ? "•" : ""}
                    </div>
                    <p className="mt-1 text-[10px] text-muted">{dayLabel(x.day, { weekday: "narrow" })}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Food: calories in vs burned, macros, meals */}
        <Section title="Food today">
          <div className="flex items-end justify-between gap-2">
            <p className="big text-3xl">
              {t.kcal_in}
              <span className="text-base text-muted"> / {kcalTarget} kcal</span>
            </p>
            <p className="text-right text-xs text-muted">{t.kcal_burned ? `Whoop: ${t.kcal_burned} burned` : "Burned: from Whoop"}</p>
          </div>
          <Bar value={(t.kcal_in / kcalTarget) * 100} color="var(--fitness)" className="mt-2" />
          <div className="mt-3 grid grid-cols-3 gap-3 text-xs">
            {[
              ["Protein", t.protein_g, proteinTarget],
              ["Carbs", t.carbs_g, profile.carbs_g],
              ["Fat", t.fat_g, profile.fat_g],
            ].map(([label, v, target]) => (
              <div key={label as string}>
                <p>
                  <span className="font-medium">{v as number}g</span>
                  <span className="text-muted">{target ? ` / ${target}` : ""}</span>
                </p>
                <Bar value={target ? ((v as number) / (target as number)) * 100 : 0} color="var(--ink)" className="mt-1" />
                <p className="mt-1 text-muted">{label as string}</p>
              </div>
            ))}
          </div>
          <ul className="mt-3">
            {(meals ?? []).map((m) => (
              <li key={m.id} className="row text-sm">
                <span className="w-14 shrink-0 text-[11px] text-muted">{fmtTime(m.eaten_at)}</span>
                <span className="min-w-0 flex-1 truncate" title={m.description}>{m.description}</span>
                <span className="text-[11px] text-muted">{[m.est_calories ? `${m.est_calories}` : null, m.protein_g ? `${Math.round(m.protein_g)}g P` : null].filter(Boolean).join(" · ")}</span>
                <form action={deleteMeal}>
                  <input type="hidden" name="id" value={m.id} />
                  <button className="px-1 text-[11px] text-faint" aria-label="Remove meal">×</button>
                </form>
              </li>
            ))}
          </ul>
          {/* Logging is a message to Martha (Nitya, 9 Dec: conversational, no forms). A plate photo still works. */}
          <AskBar className="mt-3" mode="health" lead="Log this meal (estimate calories and macros):" placeholder="Tell Martha what you ate" />
          <PhotoForm action={logMeal} requirePhoto className="mt-2" photoLabel="📷 Or snap your plate" pendingLabel="Estimating…" />
        </Section>

        {/* Water */}
        <Section title="Water" right={<span className="text-xs text-muted">goal {L(profile.water_ml)} L</span>}>
          <p className="big text-3xl">
            {L(t.water_ml)}
            <span className="text-base text-muted"> / {L(profile.water_ml)} L</span>
          </p>
          <Bar value={(t.water_ml / profile.water_ml) * 100} color="#3b82f6" className="mt-2" />
          <div className="mt-3 flex flex-wrap gap-2">
            <form action={addWater.bind(null, 250)}>
              <Submit className="btn" pending="…">+ Glass</Submit>
            </form>
            <form action={addWater.bind(null, 500)}>
              <Submit className="btn-quiet" pending="…">+ 500 ml</Submit>
            </form>
            <form action={addWater.bind(null, 750)}>
              <Submit className="btn-quiet" pending="…">+ Bottle</Submit>
            </form>
            {t.water_ml > 0 && (
              <form action={undoWater}>
                <Submit className="btn-quiet btn-sm" pending="…">Undo</Submit>
              </form>
            )}
          </div>
          <div className="mt-4 space-y-2 border-t border-line pt-3">
            <PushToggle />
            {!!subs?.length && (
              <form action={toggleWaterReminders} className="flex items-center justify-between gap-2">
                <p className="text-xs text-muted">
                  {profile.water_reminders ? `Reminding you ${profile.water_window.from}–${profile.water_window.to} when you fall behind.` : "Water reminders are paused."}
                </p>
                <input type="hidden" name="on" value={profile.water_reminders ? "0" : "1"} />
                <Submit className="btn-quiet btn-sm" pending="…">{profile.water_reminders ? "Pause" : "Resume"}</Submit>
              </form>
            )}
          </div>
        </Section>

        {/* Calories in vs burned this week */}
        <Section title="Calories this week" right={<span className="text-[11px] text-muted"><span style={{ color: "var(--fitness)" }}>■</span> eaten <span className="text-faint">■</span> burned</span>}>
          <div className="flex h-28 items-end gap-2">
            {week.map((x) => (
              <div key={x.day} className="flex flex-1 flex-col items-center gap-1" title={`${dayLabel(x.day, { weekday: "short", day: "numeric" })}: ${x.kcal_in} eaten${x.kcal_burned ? `, ${x.kcal_burned} burned` : ""}`}>
                <div className="flex h-24 w-full items-end justify-center gap-0.5">
                  <div className="w-1/2 rounded-sm" style={{ height: `${(x.kcal_in / weekMaxKcal) * 100}%`, background: "var(--fitness)", minHeight: x.kcal_in ? 2 : 0 }} />
                  <div className="w-1/2 rounded-sm bg-faint opacity-50" style={{ height: `${((x.kcal_burned ?? 0) / weekMaxKcal) * 100}%` }} />
                </div>
                <span className={`text-[10px] ${x.day === today ? "font-semibold" : "text-muted"}`}>{dayLabel(x.day, { weekday: "narrow" })}</span>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-muted">Meals logged on {week.filter((x) => x.meals > 0).length} of {week.filter((x) => x.day <= today).length} days. Balance only counts days you log.</p>
        </Section>

        {/* Body: weight and body fat */}
        <Section title="Body">
          <div className="flex items-end justify-between gap-2">
            <p className="big text-3xl">
              {latestW ? latestW.weight_kg : "—"}
              <span className="text-base text-muted"> kg</span>
            </p>
            <p className="text-right text-xs text-muted">
              {firstW && latestW && firstW !== latestW ? `${latestW.weight_kg - firstW.weight_kg >= 0 ? "+" : ""}${Math.round((latestW.weight_kg - firstW.weight_kg) * 10) / 10} kg since ${dayLabel(firstW.measured_on, { day: "numeric", month: "short" })}` : latestW ? `on ${dayLabel(latestW.measured_on, { day: "numeric", month: "short", year: "numeric" })}` : "No weigh-ins yet"}
              {profile.target_weight_kg ? <><br />goal {profile.target_weight_kg} kg</> : null}
            </p>
          </div>
          <div className="mt-2">
            <Trend points={wts.map((w) => ({ x: w.measured_on, y: w.weight_kg }))} goal={profile.target_weight_kg} />
          </div>
          {fats.length > 0 && (
            <p className="mt-1 text-xs text-muted">
              Body fat {fats.at(-1)!.body_fat_pct}% ({dayLabel(fats.at(-1)!.measured_on, { day: "numeric", month: "short" })}){profile.target_body_fat_pct ? ` · goal ${profile.target_body_fat_pct}%` : ""}
            </p>
          )}
          <AskBar className="mt-3" mode="health" lead="Log my body measurement:" placeholder="e.g. 69.2 kg this morning, waist 84" />
          <p className="mt-2 text-[11px] text-muted">Weigh in once a week, same time, before breakfast.</p>
        </Section>

        {/* Progress photos */}
        <Section title="Progress photos">
          {firstPhoto ? (
            <div className="grid grid-cols-2 gap-2">
              {[firstPhoto, lastPhoto].map((p, i) =>
                p ? (
                  <figure key={p.id} className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {url(p.path) && <img src={url(p.path)!} alt={`${p.pose} on ${p.taken_on}`} className="aspect-[3/4] w-full rounded-lg object-cover" />}
                    <figcaption className="mt-1 flex items-center justify-between text-[11px] text-muted">
                      <span>{i === 0 ? "First" : "Latest"} · {dayLabel(p.taken_on, { day: "numeric", month: "short" })}{p.weight_kg ? ` · ${p.weight_kg} kg` : ""}</span>
                      <form action={deleteProgressPhoto}>
                        <input type="hidden" name="id" value={p.id} />
                        <button className="px-1 text-faint" aria-label="Delete photo">×</button>
                      </form>
                    </figcaption>
                  </figure>
                ) : (
                  <div key="empty" className="grid aspect-[3/4] place-items-center rounded-lg border border-dashed border-line p-3 text-center text-[11px] text-muted">Add another in a few weeks to compare.</div>
                ),
              )}
            </div>
          ) : (
            <Empty>Add a front photo today. Every 2–4 weeks, same light and pose, and you&apos;ll see the change side by side.</Empty>
          )}
          {photos && photos.length > 2 && (
            <div className="scroll-x mt-2 flex gap-1">
              {photos.slice(1, -1).map((p) =>
                url(p.path) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={p.id} src={url(p.path)!} alt={p.taken_on} title={p.taken_on} className="h-14 w-11 shrink-0 rounded object-cover" />
                ) : null,
              )}
            </div>
          )}
          <PhotoForm action={addProgressPhoto} requirePhoto dateField className="mt-3" photoLabel="Choose photo" submitLabel="Save" pendingLabel="Saving…">
            <select name="pose" className="field w-24" aria-label="Pose" defaultValue="front">
              <option value="front">Front</option>
              <option value="side">Side</option>
              <option value="back">Back</option>
            </select>
          </PhotoForm>
          <p className="mt-2 text-[11px] text-muted">Private to you. Stored in Haven only.</p>
        </Section>
      </div>

      {/* Martha's weekly review */}
      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Section
          title={review ? `Martha's review · week of ${dayLabel(review.week_start, { day: "numeric", month: "short" })}` : "Martha's weekly review"}
          className="xl:col-span-1"
          right={
            <form action={reviewWeekNow}>
              <Submit className="btn-quiet btn-sm" pending="Reviewing…">{review ? "Refresh" : "Review now"}</Submit>
            </form>
          }
        >
          <div id="review" />
          {review ? (
            <>
              <Markdown text={review.summary} />
              {(review.suggestions as { area: string; change: string; why: string }[]).length > 0 && (
                <>
                  <p className="label mt-3 mb-1">Next week</p>
                  <ul className="space-y-2">
                    {(review.suggestions as { area: string; change: string; why: string }[]).map((s, i) => (
                      <li key={i} className="text-sm">
                        <span className="chip mr-1 capitalize">{s.area}</span>
                        {s.change}
                        <span className="block text-xs text-muted">{s.why}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <OpenMartha className="btn-quiet btn-sm mt-3" mode="health" prompt="About your review: ">
                Talk about it
              </OpenMartha>
            </>
          ) : (
            <Empty>Every Sunday evening I look at your Whoop data, meals, water and weight, and suggest what to change next week.</Empty>
          )}
        </Section>

        <Section title={workoutPlan?.title ?? "Workout plan"} right={workoutPlan && <span className="text-[11px] text-muted">updated {dayLabel(ymdIST(new Date(workoutPlan.created_at)), { day: "numeric", month: "short" })}</span>}>
          {workoutPlan ? (
            <details>
              <summary className="cursor-pointer text-sm">
                <span className="grid grid-cols-7 gap-1 text-center text-[10px]">
                  {DOW.map((k) => (
                    <span key={k} className={`truncate rounded px-0.5 py-1 ${k === dow ? "bg-fitness text-white" : "bg-line"}`} title={(workoutPlan.days as Record<string, string>)[k] ?? "Rest"}>
                      {((workoutPlan.days as Record<string, string>)[k] ?? "Rest").split(/[ +,(]/)[0]}
                    </span>
                  ))}
                </span>
                <span className="mt-2 block text-xs text-muted">Show the full plan</span>
              </summary>
              <Markdown text={workoutPlan.body} className="mt-2" />
            </details>
          ) : (
            <Empty>No workout plan yet. Martha will write one around your gym days, pickleball and your back and shoulder.</Empty>
          )}
          <OpenMartha className="btn-quiet btn-sm mt-3" mode="health" prompt={workoutPlan ? "Change my workout plan: " : "Make my workout plan."} send={!workoutPlan}>
            {workoutPlan ? "Change it" : "Make my plan"}
          </OpenMartha>
        </Section>

        <Section title={dietPlan?.title ?? "Diet plan"} right={dietPlan && <span className="text-[11px] text-muted">updated {dayLabel(ymdIST(new Date(dietPlan.created_at)), { day: "numeric", month: "short" })}</span>}>
          {dietPlan ? (
            <details>
              <summary className="cursor-pointer text-sm">
                {kcalTarget} kcal · {proteinTarget} g protein{profile.carbs_g ? ` · ${profile.carbs_g} g carbs` : ""}{profile.fat_g ? ` · ${profile.fat_g} g fat` : ""}
                <span className="mt-1 block text-xs text-muted">Show the full plan</span>
              </summary>
              <Markdown text={dietPlan.body} className="mt-2" />
            </details>
          ) : (
            <Empty>No diet plan yet. Martha will build one from your targets and vegetarian staples, with options your cook can rotate.</Empty>
          )}
          <OpenMartha className="btn-quiet btn-sm mt-3" mode="health" prompt={dietPlan ? "Change my diet plan: " : "Make my diet plan."} send={!dietPlan}>
            {dietPlan ? "Change it" : "Make my plan"}
          </OpenMartha>
        </Section>
      </div>
      <section className="card mt-6 flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 text-sm text-muted">{profile.confirmed_at && profile.goal_summary ? profile.goal_summary : "Training, food, water and progress, with Martha as your coach."}</p>
        <div className="flex gap-2">
          <OpenMartha className="btn-quiet" mode="health" send prompt="Coach me today: given my recovery, my plan and what I've eaten so far, what should I do for training and food today?">
            Coach me today
          </OpenMartha>
          <OpenMartha className="btn" mode="health" send prompt={profile.confirmed_at ? "Let's update my fitness goals and plans." : "Let's set my fitness goals and make my workout and diet plans."}>
            {profile.confirmed_at ? "Update goals" : "Set my goals"}
          </OpenMartha>
        </div>
      </section>
    </>
  );
}

export default function HealthPage() {
  return (
    <Suspense fallback={<Loading />}>
      <HealthContent />
    </Suspense>
  );
}
