export function Loading() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="h-8 w-48 animate-pulse rounded-lg bg-surface" />
      <div className="grid gap-4 md:grid-cols-3">
        <div className="card h-40 animate-pulse" />
        <div className="card h-40 animate-pulse" />
        <div className="card h-40 animate-pulse" />
      </div>
      <div className="card h-56 animate-pulse" />
    </div>
  );
}
