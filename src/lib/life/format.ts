import { TZ } from "@/lib/time";

export function money(n: number | null | undefined, currency = "INR", compact = false) {
  if (n == null || !Number.isFinite(n)) return "—";
  if (compact && currency === "INR" && Math.abs(n) >= 100000) {
    const l = n / 100000;
    return `₹${l >= 100 ? (l / 100).toFixed(1) + "Cr" : l.toFixed(l >= 10 ? 0 : 1) + "L"}`;
  }
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
}

export function hours(min: number) {
  const h = min / 60;
  return h >= 10 ? `${Math.round(h)}h` : `${Math.round(h * 10) / 10}h`;
}

/** "2 days", "5 hours" since an ISO time. */
export function since(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return "";
  const m = Math.max(0, (now - new Date(iso).getTime()) / 60000);
  if (m < 60) return `${Math.round(m)} min`;
  const h = m / 60;
  if (h < 24) return `${Math.round(h)} h`;
  const d = Math.round(h / 24);
  return d === 1 ? "1 day" : `${d} days`;
}

export function ymdIST(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** Monday (IST) of the week containing d, as YYYY-MM-DD. */
export function weekStartIST(d = new Date()) {
  const ymd = ymdIST(d);
  const local = new Date(`${ymd}T12:00:00+05:30`);
  const dow = (local.getUTCDay() + 6) % 7; // Mon=0
  return ymdIST(new Date(local.getTime() - dow * 86_400_000));
}

export function addDays(ymd: string, n: number) {
  return ymdIST(new Date(new Date(`${ymd}T12:00:00+05:30`).getTime() + n * 86_400_000));
}

/** ISO instant for a local IST date + "HH:MM". */
export function istInstant(ymd: string, hhmm: string) {
  return new Date(`${ymd}T${hhmm.padStart(5, "0")}:00+05:30`).toISOString();
}

export function minutesOfDayIST(iso: string) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso));
  const h = Number(p.find((x) => x.type === "hour")?.value ?? 0);
  const m = Number(p.find((x) => x.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

export function greeting(d = new Date()) {
  const h = Math.floor(minutesOfDayIST(d.toISOString()) / 60);
  return h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export function dayLabel(ymd: string, opts: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" }) {
  return new Intl.DateTimeFormat("en-IN", { timeZone: TZ, ...opts }).format(new Date(`${ymd}T12:00:00+05:30`));
}

/** Current time in ms; a named helper so render code reads clearly (server components render per request). */
export const nowMs = () => Date.now();

/** "3d overdue", "due today", "due Fri", "due 12 Jan". */
export function dueLabel(iso: string, now = Date.now()): { text: string; bad: boolean } {
  const days = Math.round((Date.parse(iso) - now) / 86_400_000);
  if (days < -1) return { text: `${-days}d overdue`, bad: true };
  if (days <= 0) return { text: "due today", bad: true };
  if (days === 1) return { text: "due tomorrow", bad: false };
  if (days < 7) return { text: `due ${new Intl.DateTimeFormat("en-IN", { timeZone: TZ, weekday: "short" }).format(new Date(iso))}`, bad: false };
  return { text: `due ${new Intl.DateTimeFormat("en-IN", { timeZone: TZ, day: "numeric", month: "short" }).format(new Date(iso))}`, bad: false };
}
