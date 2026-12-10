/**
 * When a meal was eaten, from what Martha passes to log_meal. Nitya often logs late at night,
 * after the date has changed, so she can backdate a meal ("yesterday at 11pm").
 * Times without an offset are read as IST (Asia/Calcutta, +05:30, no DST).
 */
const IST_OFFSET = "+05:30";
const MAX_BACK_DAYS = 14;
const FUTURE_SLACK_MS = 10 * 60 * 1000;

export type EatenAt = { ok: true; at: Date | null } | { ok: false; error: string };

export function parseEatenAt(raw: unknown, now: Date = new Date()): EatenAt {
  if (raw == null || (typeof raw === "string" && raw.trim() === "")) return { ok: true, at: null };
  if (typeof raw !== "string") return { ok: false, error: "eaten_at must be a date-time string like 2026-12-09T23:00." };
  let s = raw.trim().replace(" ", "T");
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) s += "T13:00"; // a date with no time: count it on that day
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) s += IST_OFFSET;
  const at = new Date(s);
  if (Number.isNaN(at.getTime())) return { ok: false, error: `Couldn't read eaten_at "${raw}". Use YYYY-MM-DDTHH:MM in IST.` };
  if (at.getTime() > now.getTime() + FUTURE_SLACK_MS) return { ok: false, error: "eaten_at is in the future. Use when he actually ate it, or null for now." };
  if (now.getTime() - at.getTime() > MAX_BACK_DAYS * 86_400_000) return { ok: false, error: `eaten_at is more than ${MAX_BACK_DAYS} days ago; check the date with Nitya.` };
  return { ok: true, at };
}

/** "Tue 9 Dec, 11:00 pm" in IST, for Martha's confirmation. */
export function istLabel(d: Date): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Calcutta", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(d);
}
