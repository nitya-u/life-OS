import type { LoggedSet } from "./exercises";

export type QuickSet = { weight_kg: number | null; reps: number | null; seconds: number | null; count: number };

/**
 * The common gym shorthand, parsed without a round trip to Martha: "50x10", "52.5 kg for 8",
 * "3 sets of 40 x 12", "9 reps", "45s", "same". Anything else (exercise names, corrections) returns null.
 */
export function quickParse(text: string, last: LoggedSet | null): QuickSet[] | null {
  let t = text.toLowerCase().trim().replace(/[.!]+$/, "").replace(/×/g, "x");
  if (/^(same( again| as before)?|again|repeat|ditto)$/.test(t)) return last ? [{ weight_kg: last.weight_kg, reps: last.reps, seconds: last.seconds, count: 1 }] : null;
  let count = 1;
  const sets = t.match(/^(\d)\s*(?:sets?|x)\s*(?:of\s+)?(?=\d)/);
  if (sets && /^(\d)\s*sets?/.test(t)) {
    count = Number(sets[1]);
    t = t.slice(sets[0].length);
  }
  const lbs = /\b(lb|lbs|pounds?)\b/.test(t);
  const toKg = (n: number) => (lbs ? Math.round(n * 0.4536 * 10) / 10 : n);
  const wr = t.match(/^(\d+(?:\.\d+)?)\s*(?:kgs?|kilos?|lbs?|pounds?)?\s*(?:x|for|\*|by)\s*(\d+)\s*(?:reps?)?$/);
  if (wr) return [{ weight_kg: toKg(Number(wr[1])), reps: Number(wr[2]), seconds: null, count }];
  const r = t.match(/^(\d+)\s*reps?$/);
  if (r) return [{ weight_kg: last?.weight_kg ?? null, reps: Number(r[1]), seconds: null, count }];
  const s = t.match(/^(\d+)\s*(?:s|sec|secs|seconds?)$/);
  if (s) return [{ weight_kg: null, reps: null, seconds: Number(s[1]), count }];
  return null;
}
