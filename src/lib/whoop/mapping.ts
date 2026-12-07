/** Whoop cycles start at sleep onset (usually the night before). The "day" is the IST date six hours later. */
export function whoopDay(cycleStartIso: string): string {
  const t = new Date(new Date(cycleStartIso).getTime() + 6 * 3600_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Calcutta", year: "numeric", month: "2-digit", day: "2-digit" }).format(t);
}
