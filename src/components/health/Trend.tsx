/** Tiny line chart for weight over time, with an optional goal line. */
export function Trend({ points, goal, height = 64 }: { points: { x: string; y: number }[]; goal?: number | null; height?: number }) {
  if (points.length < 2) return null;
  const w = 300;
  const ys = points.map((p) => p.y).concat(goal != null ? [goal] : []);
  const min = Math.min(...ys) - 0.5;
  const max = Math.max(...ys) + 0.5;
  const t0 = new Date(points[0].x).getTime();
  const t1 = new Date(points.at(-1)!.x).getTime() || t0 + 1;
  const X = (x: string) => ((new Date(x).getTime() - t0) / Math.max(1, t1 - t0)) * (w - 8) + 4;
  const Y = (y: number) => height - 4 - ((y - min) / Math.max(0.1, max - min)) * (height - 8);
  const d = points.map((p, i) => `${i ? "L" : "M"}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${height}`} className="w-full" style={{ height }} role="img" aria-label="Weight trend">
      {goal != null && <line x1="0" x2={w} y1={Y(goal)} y2={Y(goal)} stroke="var(--fitness)" strokeDasharray="4 4" strokeWidth="1" opacity="0.6" />}
      <path d={d} fill="none" stroke="var(--ink)" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" />
      {points.map((p) => (
        <circle key={p.x + p.y} cx={X(p.x)} cy={Y(p.y)} r="2.5" fill="var(--ink)" />
      ))}
    </svg>
  );
}
