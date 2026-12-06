/** Whoop-style ring: a lit arc on a dim track with the figure in the middle. */
export function Ring({
  value,
  size = 120,
  stroke = 10,
  color,
  label,
  sub,
}: {
  value: number | null; // 0-100
  size?: number;
  stroke?: number;
  color?: string;
  label?: React.ReactNode;
  sub?: React.ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = value == null ? 0 : Math.max(0, Math.min(100, value));
  const col = color ?? (value == null ? "var(--faint)" : v >= 67 ? "var(--good)" : v >= 34 ? "var(--warn)" : "var(--bad)");
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={value == null ? "No data" : `${Math.round(v)}%`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
        <circle
          className="ring-anim"
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={col}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v / 100)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ filter: value == null ? undefined : `drop-shadow(0 0 6px color-mix(in srgb, ${col} 45%, transparent))` }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <div className="big leading-none" style={{ fontSize: size * 0.24 }}>{label ?? (value == null ? "—" : `${Math.round(v)}%`)}</div>
          {sub && <div className="mt-1 text-[11px] text-muted">{sub}</div>}
        </div>
      </div>
    </div>
  );
}

/** Thin progress bar. */
export function Bar({ value, color = "var(--ink)", className = "" }: { value: number; color?: string; className?: string }) {
  return (
    <div className={`h-1.5 overflow-hidden rounded-full bg-line ${className}`}>
      <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} />
    </div>
  );
}
