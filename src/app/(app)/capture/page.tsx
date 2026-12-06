import Link from "next/link";
import { Suspense } from "react";
import { Loading } from "@/components/Loading";
import { PageHeader } from "@/components/ui/Page";
import { Submit } from "@/components/ui/Submit";
import { db } from "@/lib/life/data";
import { LANES, LANE_LABEL } from "@/lib/life/lanes";
import { captureExpense, captureJournal, captureMeal, captureNote, captureTask, captureWorkout } from "../life-actions";

const TABS = [
  { key: "task", label: "Task" },
  { key: "expense", label: "Expense" },
  { key: "note", label: "Note" },
  { key: "journal", label: "Journal" },
  { key: "meal", label: "Meal" },
  { key: "workout", label: "Workout" },
] as const;
type Tab = (typeof TABS)[number]["key"];
const EXPENSE_CATS = ["Groceries", "Eating out", "Home", "Kids", "Health", "Travel", "Shopping", "Bills", "Transport", "Gifts", "Other"];
const MOODS = ["😞", "😕", "😐", "🙂", "😄"];

async function Businesses() {
  const { data } = await (await db()).from("businesses").select("id, name").order("name");
  return (
    <select name="business_id" className="field" defaultValue="">
      <option value="">No business</option>
      {(data ?? []).map((b) => (
        <option key={b.id} value={b.id}>
          {b.name}
        </option>
      ))}
    </select>
  );
}

function TaskForm() {
  return (
    <form action={captureTask} className="grid gap-3">
      <input name="title" required autoFocus placeholder="What needs doing?" className="field big" />
      <div className="grid grid-cols-2 gap-2">
        <select name="lane" className="field" defaultValue="">
          <option value="">Lane: let Martha decide</option>
          {LANES.map((l) => (
            <option key={l} value={l}>
              {LANE_LABEL[l]}
            </option>
          ))}
        </select>
        <input name="due" type="date" className="field" aria-label="Due date" />
      </div>
      <Suspense fallback={<select className="field" disabled><option>Loading…</option></select>}>
        <Businesses />
      </Suspense>
      <Submit>Add task</Submit>
    </form>
  );
}

function ExpenseForm() {
  return (
    <form action={captureExpense} className="grid gap-3">
      <div className="flex gap-2">
        <select name="currency" className="field w-24" defaultValue="INR" aria-label="Currency">
          <option>INR</option>
          <option>USD</option>
          <option>EUR</option>
          <option>GBP</option>
        </select>
        <input name="amount" required inputMode="decimal" autoFocus placeholder="Amount" className="field big flex-1" />
      </div>
      <input name="merchant" placeholder="Where / what" className="field" />
      <div className="flex flex-wrap gap-1.5">
        {EXPENSE_CATS.map((c, i) => (
          <label key={c} className="cursor-pointer">
            <input type="radio" name="category" value={c} defaultChecked={i === 0} className="peer sr-only" />
            <span className="chip peer-checked:border-ink peer-checked:text-ink">{c}</span>
          </label>
        ))}
      </div>
      <fieldset className="flex gap-1.5">
        <legend className="label mb-1">Paid by</legend>
        {[
          ["nitya", "Me"],
          ["partner", "My wife"],
          ["joint", "Joint"],
        ].map(([v, l], i) => (
          <label key={v} className="cursor-pointer">
            <input type="radio" name="paid_by" value={v} defaultChecked={i === 0} className="peer sr-only" />
            <span className="chip peer-checked:border-ink peer-checked:text-ink">{l}</span>
          </label>
        ))}
      </fieldset>
      <Submit>Log expense</Submit>
    </form>
  );
}

function NoteForm() {
  return (
    <form action={captureNote} className="grid gap-3">
      <textarea name="body" required autoFocus rows={6} placeholder="Idea, thought, something to remember…" className="field" />
      <Suspense fallback={null}>
        <Businesses />
      </Suspense>
      <Submit>Save note</Submit>
    </form>
  );
}

function JournalForm() {
  return (
    <form action={captureJournal} className="grid gap-3">
      <textarea name="body" required autoFocus rows={7} placeholder="How was today?" className="field" />
      <fieldset className="flex gap-1">
        <legend className="sr-only">Mood</legend>
        {MOODS.map((m, i) => (
          <label key={i} className="cursor-pointer">
            <input type="radio" name="mood" value={i + 1} className="peer sr-only" />
            <span className="grid h-10 w-10 place-items-center rounded-lg border border-line text-lg peer-checked:border-ink peer-checked:bg-hover" aria-label={`Mood ${i + 1}`}>
              {m}
            </span>
          </label>
        ))}
      </fieldset>
      <p className="text-xs text-muted">Your full journal lives in Notion. This is today&apos;s quick entry.</p>
      <Submit>Save entry</Submit>
    </form>
  );
}

function MealForm() {
  return (
    <form action={captureMeal} className="grid gap-3">
      <input name="description" required autoFocus placeholder="What did you eat?" className="field big" />
      <div className="grid grid-cols-2 gap-2">
        <input name="protein_g" inputMode="numeric" placeholder="Protein (g)" className="field" />
        <input name="calories" inputMode="numeric" placeholder="Calories" className="field" />
      </div>
      <p className="text-xs text-muted">Leave the numbers blank and Martha will estimate them.</p>
      <Submit>Log meal</Submit>
    </form>
  );
}

function WorkoutForm() {
  return (
    <form action={captureWorkout} className="grid gap-3">
      <input name="kind" required autoFocus placeholder="Strength, run, yoga…" className="field big" list="workout-kinds" />
      <datalist id="workout-kinds">
        <option value="Strength" />
        <option value="Run" />
        <option value="Walk" />
        <option value="Yoga" />
        <option value="Swim" />
        <option value="Cycling" />
      </datalist>
      <input name="minutes" inputMode="numeric" placeholder="Minutes" className="field" />
      <Submit>Log workout</Submit>
    </form>
  );
}

const FORMS: Record<Tab, () => React.ReactNode> = {
  task: TaskForm,
  expense: ExpenseForm,
  note: NoteForm,
  journal: JournalForm,
  meal: MealForm,
  workout: WorkoutForm,
};

async function CaptureContent({ searchParams }: { searchParams: PageProps<"/capture">["searchParams"] }) {
  const sp = await searchParams;
  const t = (TABS.find((x) => x.key === sp.t)?.key ?? "task") as Tab;
  const Form = FORMS[t];
  return (
    <>
      <div className="scroll-x -mx-4 mb-4 flex gap-1.5 px-4" role="tablist">
        {TABS.map((x) => (
          <Link key={x.key} href={`/capture?t=${x.key}`} role="tab" aria-selected={x.key === t} className={`chip shrink-0 ${x.key === t ? "border-ink text-ink" : ""}`}>
            {x.label}
          </Link>
        ))}
      </div>
      <div className="card p-4">
        <Form key={t} />
      </div>
    </>
  );
}

export default function CapturePage(props: PageProps<"/capture">) {
  return (
    <div className="mx-auto max-w-lg">
      <PageHeader title="Quick add" sub="Capture it now, Martha sorts it out later." />
      <Suspense fallback={<Loading />}>
        <CaptureContent searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}
