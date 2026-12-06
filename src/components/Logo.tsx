/** The Life OS mark (from Nitya's logo). Inherits text colour, so it works on light and dark backgrounds. */
export function Logo({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="395 437 965 882" width={size} height={size} className={className} role="img" aria-label="Life OS">
      <g fill="none" stroke="currentColor" strokeWidth="40">
        <path d="M415 1318V457H1339V1318" />
        <path d="M611 666V1297H1143V666" />
      </g>
    </svg>
  );
}
