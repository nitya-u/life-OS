export function Loading() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="h-8 w-48 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
      <div className="card h-24 animate-pulse" />
      <div className="card h-40 animate-pulse" />
    </div>
  );
}
