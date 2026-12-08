/**
 * Haven's body dials: recovery, strain, sleep and 7-day trends.
 * Pure SVG server components. Status colours (good/warn/bad) are only used for recovery and sleep
 * performance, always with a word beside them; strain and sleep have their own single hue.
 */

export type VitalDay = {
  day: string;
  recovery_pct: number | null;
  hrv_ms: number | null;
  resting_hr: number | null;
  sleep_hours: number | null;
  sleep_performance_pct: number | null;
  sleep_need_hours?: number | null;
  day_strain: number | null;
};

/** One place that decides which Whoop row is "today", so every card reads the same record. */
export function pickToday(rows: VitalDay[], today: string) {
  const t = rows.find((r) => r.day === today) ?? null;
  const scored = t?.recovery_pct != null ? t : null;
  const lastScored = [...rows].reverse().find((r) => r.recovery_pct != null && r.day < today) ?? null;
  return { row: t, scored, lastScored };
}

export function recoveryBand(v: number | null | undefined) {
  if (v == null) return { word: "Not scored", color: "var(--faint)" };
  if (v >= 67) return { word: "Ready to push", color: "var(--good)" };
  if (v >= 34) return { word: "Steady", color: "var(--warn)" };
  return { word: "Take it easy", color: "var(--bad)" };
}

export function sleepBand(v: number | null | undefined) {
  if (v == null) return { word: "—", color: "var(--faint)" };
  if (v >= 85) return { word: "Well rested", color: "var(--good)" };
  if (v >= 70) return { word: "Enough", color: "var(--warn)" };
  return { word: "Short", color: "var(--bad)" };
}

export function strainWord(v: number | null | undefined) {
  if (v == null) return "—";
  if (v < 10) return "Light";
  if (v < 14) return "Moderate";
  if (v < 18) return "High";
  return "All out";
}

const short = (day: string) => new Intl.DateTimeFormat("en-GB", { weekday: "narrow", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
const long = (day: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));

/** Square box that shrinks to fit its column (up to `size`), so three dials sit side by side on a phone. */
const fluidBox = (size: number): React.CSSProperties => ({ width: "100%", maxWidth: size, aspectRatio: "1 / 1", containerType: "inline-size" });

function arcPath(cx: number, cy: number, r: number, a0: number, a1: number) {
  const p = (a: number) => [cx + r * Math.cos((a * Math.PI) / 180), cy + r * Math.sin((a * Math.PI) / 180)];
  const [x0, y0] = p(a0);
  const [x1, y1] = p(a1);
  return `M${x0.toFixed(2)},${y0.toFixed(2)} A${r},${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)},${y1.toFixed(2)}`;
}

/** A full ring (recovery, sleep performance): lit arc on a dim track, figure in the middle. */
export function Dial({
  value,
  max = 100,
  color,
  size = 120,
  stroke = 10,
  center,
  unit,
  caption,
  label,
}: {
  value: number | null;
  max?: number;
  color: string;
  size?: number;
  stroke?: number;
  center?: React.ReactNode;
  unit?: string;
  caption?: React.ReactNode;
  label: string;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = value == null ? 0 : Math.max(0, Math.min(max, value)) / max;
  return (
    <div className="relative shrink-0" style={fluidBox(size)}>
      <svg width="100%" height="100%" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={value == null ? `${label}: no data` : `${label}: ${value}${unit ?? ""}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
        {value != null && (
          <circle
            className="ring-anim"
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - v)}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            style={{ filter: `drop-shadow(0 0 6px color-mix(in srgb, ${color} 40%, transparent))` }}
          />
        )}
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <div className="big leading-none" style={{ fontSize: "24cqw" }}>
            {center ?? (value == null ? "—" : Math.round(value))}
            {value != null && unit && <span style={{ fontSize: "12cqw" }} className="text-muted">{unit}</span>}
          </div>
          {caption && <div className="mt-1 px-2 text-[11px] leading-tight text-muted">{caption}</div>}
        </div>
      </div>
    </div>
  );
}

/** Strain on Whoop's 0–21 scale: a 270° gauge with quiet ticks at the level boundaries. */
export function StrainGauge({ value, size = 120, stroke = 10, caption = true }: { value: number | null; size?: number; stroke?: number; caption?: boolean }) {
  const r = (size - stroke) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const A0 = 135;
  const SPAN = 270;
  const v = value == null ? 0 : Math.max(0, Math.min(21, value)) / 21;
  const len = (2 * Math.PI * r * SPAN) / 360;
  const tick = (s: number) => {
    const a = ((A0 + (s / 21) * SPAN) * Math.PI) / 180;
    const r0 = r - stroke / 2 - 2;
    const r1 = r - stroke / 2 - (size > 80 ? 6 : 4);
    return <line key={s} x1={cx + r0 * Math.cos(a)} y1={cy + r0 * Math.sin(a)} x2={cx + r1 * Math.cos(a)} y2={cy + r1 * Math.sin(a)} stroke="var(--faint)" strokeWidth={1} />;
  };
  return (
    <div className="relative shrink-0" style={fluidBox(size)}>
      <svg width="100%" height="100%" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={value == null ? "Strain: no data" : `Strain ${value} of 21, ${strainWord(value)}`}>
        <path d={arcPath(cx, cy, r, A0, A0 + SPAN)} fill="none" stroke="var(--line)" strokeWidth={stroke} strokeLinecap="round" />
        {value != null && value > 0 && (
          <path
            className="ring-anim"
            d={arcPath(cx, cy, r, A0, A0 + SPAN)}
            fill="none"
            stroke="var(--strain)"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={len}
            strokeDashoffset={len * (1 - Math.max(v, 0.012))}
            style={{ filter: "drop-shadow(0 0 6px color-mix(in srgb, var(--strain) 40%, transparent))" }}
          />
        )}
        {size > 60 && [10, 14, 18].map(tick)}
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <div className="big leading-none" style={{ fontSize: "24cqw" }}>{value == null ? "—" : value.toFixed(1)}</div>
          {caption && <div className="mt-1 text-[11px] text-muted">{strainWord(value)}</div>}
        </div>
      </div>
    </div>
  );
}

/** 7 small bars for recovery, each coloured by its band. Missing days are a faint stub. */
export function RecoveryBars({ days, today, height = 40, labels = true }: { days: VitalDay[]; today: string; height?: number; labels?: boolean }) {
  return (
    <div className="flex items-end gap-[3px]" role="img" aria-label="Recovery, last 7 days">
      {days.map((d) => {
        const b = recoveryBand(d.recovery_pct);
        const h = d.recovery_pct == null ? 3 : Math.max(4, (d.recovery_pct / 100) * height);
        return (
          <div key={d.day} className="flex flex-1 flex-col items-center gap-1">
            <div className="flex w-full items-end" style={{ height }}>
              <div className="w-full rounded-t-[3px] rounded-b-[1px]" style={{ height: h, background: b.color, opacity: d.recovery_pct == null ? 0.4 : d.day === today ? 1 : 0.7 }}>
                <title>{`${long(d.day)}: ${d.recovery_pct == null ? "not scored" : `${d.recovery_pct}% recovery`}`}</title>
              </div>
            </div>
            {labels && <span className={`text-[10px] leading-none ${d.day === today ? "font-semibold text-ink" : "text-faint"}`}>{short(d.day)}</span>}
          </div>
        );
      })}
    </div>
  );
}

/** Sleep hours per night against the need (a tick on each bar). */
export function SleepBars({ days, today, height = 40 }: { days: VitalDay[]; today: string; height?: number }) {
  const max = Math.max(9, ...days.map((d) => Math.max(d.sleep_hours ?? 0, d.sleep_need_hours ?? 0)));
  return (
    <div className="flex items-end gap-[3px]" role="img" aria-label="Sleep hours against need, last 7 nights">
      {days.map((d) => (
        <div key={d.day} className="flex flex-1 flex-col items-center gap-1">
          <div className="relative flex w-full items-end" style={{ height }}>
            <div className="w-full rounded-t-[3px] rounded-b-[1px]" style={{ height: d.sleep_hours ? (d.sleep_hours / max) * height : 3, background: "var(--sleep)", opacity: d.sleep_hours ? (d.day === today ? 1 : 0.7) : 0.3 }}>
              <title>{`${long(d.day)}: ${d.sleep_hours ?? "?"}h slept${d.sleep_need_hours ? ` of ${d.sleep_need_hours}h needed` : ""}`}</title>
            </div>
            {d.sleep_need_hours != null && <div className="absolute inset-x-0 h-[2px] rounded bg-ink opacity-40" style={{ bottom: (d.sleep_need_hours / max) * height }} />}
          </div>
          <span className={`text-[10px] leading-none ${d.day === today ? "font-semibold text-ink" : "text-faint"}`}>{short(d.day)}</span>
        </div>
      ))}
    </div>
  );
}

/** Sparkline with a dashed 7-day average and the latest point marked. */
export function Spark({ days, pick, color = "var(--ink)", width = 120, height = 32, unit = "" }: { days: VitalDay[]; pick: (d: VitalDay) => number | null; color?: string; width?: number; height?: number; unit?: string }) {
  const pts = days.map((d, i) => ({ i, d, y: pick(d) })).filter((p) => p.y != null) as { i: number; d: VitalDay; y: number }[];
  if (pts.length < 2) return <div style={{ height }} />;
  const ys = pts.map((p) => p.y);
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  const pad = Math.max(1, (hi - lo) * 0.15);
  const X = (i: number) => 4 + (i / Math.max(1, days.length - 1)) * (width - 8);
  const Y = (y: number) => height - 4 - ((y - (lo - pad)) / (hi - lo + 2 * pad)) * (height - 8);
  const avg = ys.reduce((a, b) => a + b, 0) / ys.length;
  const path = pts.map((p, k) => `${k ? "L" : "M"}${X(p.i).toFixed(1)},${Y(p.y).toFixed(1)}`).join(" ");
  const last = pts.at(-1)!;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full" style={{ height }} role="img" aria-label="7-day trend">
      <line x1={0} x2={width} y1={Y(avg)} y2={Y(avg)} stroke="var(--faint)" strokeDasharray="3 3" strokeWidth={1} />
      <path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {pts.map((p) => (
        <circle key={p.d.day} cx={X(p.i)} cy={Y(p.y)} r={p === last ? 3.5 : 6} fill={p === last ? color : "transparent"} stroke={p === last ? "var(--surface)" : "none"} strokeWidth={p === last ? 1.5 : 0}>
          <title>{`${long(p.d.day)}: ${Math.round(p.y)}${unit}`}</title>
        </circle>
      ))}
    </svg>
  );
}

/** Change against the average of the earlier days, with "better" defined per metric. */
export function Delta({ days, pick, better, unit = "" }: { days: VitalDay[]; pick: (d: VitalDay) => number | null; better: "up" | "down"; unit?: string }) {
  const vals = days.map(pick);
  const cur = vals.at(-1);
  const prev = vals.slice(0, -1).filter((v): v is number => v != null);
  if (cur == null || prev.length < 2) return null;
  const avg = prev.reduce((a, b) => a + b, 0) / prev.length;
  const diff = Math.round(cur - avg);
  if (diff === 0) return <span className="text-[11px] text-muted">at your average</span>;
  const good = better === "up" ? diff > 0 : diff < 0;
  return (
    <span className="text-[11px] text-muted">
      <span style={{ color: good ? "var(--good)" : "var(--bad)" }}>{diff > 0 ? "▲" : "▼"}</span> {Math.abs(diff)}
      {unit} vs avg
    </span>
  );
}

/**
 * Recovery, sleep and strain as one Activity-style stack of rings (outer to inner).
 * Each ring is a share of its own scale: recovery %, sleep performance %, strain of 21.
 */
export function NestedRings({
  rings,
  size = 112,
  stroke = 11,
  gap = 3,
}: {
  rings: { value: number | null; max: number; color: string; label: string }[];
  size?: number;
  stroke?: number;
  gap?: number;
}) {
  const c = size / 2;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={rings.map((r) => `${r.label} ${r.value ?? "no data"}`).join(", ")} className="shrink-0">
      {rings.map((ring, i) => {
        const r = c - stroke / 2 - i * (stroke + gap);
        if (r <= stroke / 2) return null;
        const len = 2 * Math.PI * r;
        const v = ring.value == null ? 0 : Math.max(0, Math.min(ring.max, ring.value)) / ring.max;
        return (
          <g key={ring.label}>
            <circle cx={c} cy={c} r={r} fill="none" stroke={`color-mix(in srgb, ${ring.color} 18%, transparent)`} strokeWidth={stroke} />
            {ring.value != null && v > 0 && (
              <circle
                className="ring-anim"
                cx={c}
                cy={c}
                r={r}
                fill="none"
                stroke={ring.color}
                strokeWidth={stroke}
                strokeLinecap="round"
                strokeDasharray={len}
                strokeDashoffset={len * (1 - Math.max(v, 0.02))}
                transform={`rotate(-90 ${c} ${c})`}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}
