import { clearTask } from "@/app/(app)/life-actions";

/**
 * "This shouldn't be here": delete it, say it isn't Nitya's, isn't a task, or was closed long ago.
 * The optional note teaches Martha, so similar mail doesn't come back as a task.
 */
export function TaskClear({ taskId, title }: { taskId: string; title: string }) {
  return (
    <details className="group">
      <summary className="btn-quiet btn-sm cursor-pointer list-none [&::-webkit-details-marker]:hidden">Not for me…</summary>
      <form className="mt-2 w-full space-y-2 rounded-lg border border-line bg-surface p-2.5">
        <label className="block text-[11px] text-muted" htmlFor={`why-${taskId}`}>
          Tell Martha why (optional, she learns from it)
        </label>
        <textarea
          id={`why-${taskId}`}
          name="why"
          rows={2}
          className="field w-full resize-y text-sm"
          placeholder={`e.g. "My team handles invoices I'm CC'd on" or "Sorted in October"`}
          aria-label={`Why "${title}" isn't yours`}
        />
        <div className="flex flex-wrap gap-1.5">
          <button formAction={clearTask.bind(null, taskId, "not_mine")} className="btn-quiet btn-sm">Not my task</button>
          <button formAction={clearTask.bind(null, taskId, "closed")} className="btn-quiet btn-sm">Closed long ago</button>
          <button formAction={clearTask.bind(null, taskId, "not_task")} className="btn-quiet btn-sm">Not a task</button>
          <button formAction={clearTask.bind(null, taskId, "delete")} className="btn-quiet btn-sm text-red-400">Delete</button>
        </div>
      </form>
    </details>
  );
}
