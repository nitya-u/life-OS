/**
 * Small visual pieces for the big-screen Home: water glasses, segmented progress bars, a mini
 * column chart and a meter row. Pure server components (SVG + divs), no client JS.
 */

/** Water as glasses: each glass fills in turn; the current one fills partly. */
export function WaterGlasses({ ml, goalMl, glassMl = 250, max = 16 }: { ml: number; goalMl: number; glassMl?: number; max?: number }) {
  const n = Math.min(max, Math.max(1, Math.round(goalMl / glassMl)));
  const full = ml / glassMl;
  return (
    <div className="flex flex-wrap gap-1" role="img" aria-label={`${Math.floor(full)} of ${n} glasses`}>
      {Array.from({ length: n }, (_, i) => {
        const f = Math.max(0, Math.min(1, full - i));
        return <Glass key={i} fill={f} />;
      })}
    </div>
  );
}

function Glass({ fill, w = 16, h = 22 }: { fill: number; w?: number; h?: number }) {
  // Tapered glass: wider at the top. Water height = fill.
  const top = 1.5;
  const bottom = h - 1.5;
  const water = bottom - (bottom - top - 2) * fill;
  const id = `g${Math.round(fill * 100)}`;
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <defs>
        <clipPath id={id}>
          <path d={`M1.5 ${top} L${w - 1.5} ${top} L${w - 3.5} ${bottom} L3.5 ${bottom} Z`} />
        </clipPath>
      </defs>
      {fill > 0 && <rect x="0" y={water} width={w} height={h} fill="var(--strain)" opacity={fill >= 1 ? 0.9 : 0.6} clipPath={`url(#${id})`} />}
      <path d={`M1.5 ${top} L${w - 1.5} ${top} L${w - 3.5} ${bottom} L3.5 ${bottom} Z`} fill="none" stroke={fill > 0 ? "var(--strain)" : "var(--faint)"} strokeWidth="1.2" strokeLinejoin="round" opacity={fill > 0 ? 1 : 0.6} />
    </svg>
  );
}

export type Segment = { value: number; color: string; label: string };

/** A stacked bar with a legend underneath: the "detailed progress bar" for a business or a budget. */
export function SegmentBar({ segments, total, height = 8, legend = true }: { segments: Segment[]; total?: number; height?: number; legend?: boolean }) {
  const sum = total ?? segments.reduce((s, x) => s + x.value, 0);
  return (
    <div>
      <div className="flex w-full gap-[2px] overflow-hidden rounded-full bg-line" style={{ height }}>
        {sum > 0 &&
          segments
            .filter((s) => s.value > 0)
            .map((s) => (
              <div key={s.label} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(s.value / sum) * 100}%`, background: s.color }} title={`${s.label}: ${s.value}`} />
            ))}
      </div>
      {legend && (
        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted">
          {segments
            .filter((s) => s.value > 0)
            .map((s) => (
              <span key={s.label} className="inline-flex items-center gap-1 tabular-nums">
                <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: s.color }} />
                {s.value} {s.label}
              </span>
            ))}
        </div>
      )}
    </div>
  );
}

/** Label, figure and a bar against a target, with a tick at "where you should be by now". */
export function Meter({ label, value, target, unit = "", color, pace, icon }: { label: string; value: number; target: number; unit?: string; color: string; pace?: number; icon?: React.ReactNode }) {
  const pct = target > 0 ? Math.min(100, (value / target) * 100) : 0;
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 text-muted">
          {icon}
          {label}
        </span>
        <span className="tabular-nums">
          <span className="font-medium text-ink">{Math.round(value).toLocaleString("en-IN")}</span>
          <span className="text-muted">
            {" "}
            / {Math.round(target).toLocaleString("en-IN")}
            {unit}
          </span>
        </span>
      </div>
      <div className="relative h-1.5 overflow-hidden rounded-full bg-line">
        <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${pct}%`, background: color }} />
        {pace != null && pace > 0 && pace < 1 && <div className="absolute inset-y-[-2px] w-[2px] rounded bg-ink/60" style={{ left: `${pace * 100}%` }} title="Where you'd be on pace" />}
      </div>
    </div>
  );
}

/** Mini stacked columns (e.g. tasks closed per day: yours and the team's). */
export function Columns({ data, height = 56, colors }: { data: { label: string; a: number; b?: number; highlight?: boolean; title?: string }[]; height?: number; colors: [string, string?] }) {
  const max = Math.max(1, ...data.map((d) => d.a + (d.b ?? 0)));
  return (
    <div className="flex items-end gap-[3px]" role="img" aria-label="Daily chart">
      {data.map((d, i) => (
        <div key={i} className="flex flex-1 flex-col items-center gap-1">
          <div className="flex w-full flex-col justify-end" style={{ height }} title={d.title}>
            {d.b ? <div className="w-full rounded-t-[2px]" style={{ height: (d.b / max) * height, background: colors[1], opacity: d.highlight ? 1 : 0.75 }} /> : null}
            <div className={`w-full ${d.b ? "" : "rounded-t-[2px]"} rounded-b-[1px]`} style={{ height: Math.max(d.a ? 2 : 1, (d.a / max) * height), background: d.a ? colors[0] : "var(--line)", opacity: d.highlight ? 1 : 0.75 }} />
          </div>
          <span className={`text-[10px] leading-none ${d.highlight ? "font-semibold text-ink" : "text-faint"}`}>{d.label}</span>
        </div>
      ))}
    </div>
  );
}

/** A quiet stat with an icon, for the top strip. */
export function Stat({ icon, label, value, sub, tone }: { icon: React.ReactNode; label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-line bg-raised px-3 py-2.5">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg" style={{ background: `color-mix(in srgb, ${tone ?? "var(--muted)"} 16%, transparent)`, color: tone ?? "var(--muted)" }}>
        {icon}
      </span>
      <div className="min-w-0">
        <p className="truncate text-[11px] text-muted">{label}</p>
        <p className="big truncate text-[15px] leading-tight">{value}</p>
        {sub && <p className="truncate text-[11px] text-muted">{sub}</p>}
      </div>
    </div>
  );
}
