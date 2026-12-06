export const TZ = "Asia/Calcutta";

/** Start and end of "today" in Nitya's timezone, as ISO strings. */
export function todayRange(now = new Date(), tz = TZ) {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const start = new Date(`${ymd}T00:00:00+05:30`);
  const end = new Date(start.getTime() + 86_400_000);
  return { ymd, start: start.toISOString(), end: end.toISOString() };
}

export function fmtTime(iso: string | null, tz = TZ) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-IN", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

export function fmtDay(iso: string | null, tz = TZ) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-IN", { timeZone: tz, weekday: "short", day: "numeric", month: "short" }).format(new Date(iso));
}

export function daysAgoISO(days: number, now = new Date()) {
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}
