import { completeTask } from "@/app/(app)/actions";
import { fmtDay } from "@/lib/time";

export type TaskLite = {
  id: string;
  title: string;
  priority: number;
  due_at: string | null;
  businesses?: { name: string; color: string | null } | null;
};

const P = ["", "bg-rose-100 text-rose-700", "bg-amber-100 text-amber-700", "bg-slate-100 text-slate-600", "bg-slate-100 text-slate-400"];

export function TaskRow({ task }: { task: TaskLite }) {
  return (
    <li className="flex items-start gap-3 py-2">
      <form action={completeTask.bind(null, task.id)}>
        <button aria-label="Mark done" className="mt-0.5 h-5 w-5 rounded-full border-2 border-slate-300 hover:border-sky-500" />
      </form>
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-snug">{task.title}</p>
        <div className="mt-1 flex flex-wrap gap-1.5">
          <span className={`chip ${P[task.priority]}`}>P{task.priority}</span>
          {task.businesses && <span className="chip bg-sky-50 text-sky-700">{task.businesses.name}</span>}
          {task.due_at && <span className="chip bg-slate-100 text-slate-600">Due {fmtDay(task.due_at)}</span>}
        </div>
      </div>
    </li>
  );
}
