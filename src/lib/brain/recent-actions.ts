import "server-only";
import { getState, setState } from "../connectors/store";

/**
 * What Martha has actually done lately (calls placed, calendar changes, messages sent,
 * replies from calls). Chat history only carries text, so without this a later turn can't
 * tell whether an earlier "I'm calling Paavan now" really happened (8 Dec: she decided it
 * hadn't and rang him again 2+ hours late). Goes into every turn's context.
 */
const KEY = "actions.recent";
const KEEP_MS = 24 * 3600_000;
type Item = { at: number; what: string };

export async function logAction(what: string): Promise<void> {
  try {
    const items = (await getState<{ items: Item[] }>(KEY))?.items ?? [];
    const fresh = items.filter((i) => Date.now() - i.at < KEEP_MS).slice(-29);
    await setState(KEY, { items: [...fresh, { at: Date.now(), what: what.slice(0, 300) }] });
  } catch {
    // Never let the log break the action itself.
  }
}

const time = (ms: number) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", weekday: "short", hour: "numeric", minute: "2-digit" }).format(new Date(ms));

export function formatActions(items: Item[], now = Date.now()): string {
  const fresh = items.filter((i) => now - i.at < KEEP_MS);
  if (!fresh.length) return "";
  return `<done_recently>What you have actually done in the last 24 h (IST). Never redo something listed here unless Nitya asks again. Earlier chat turns may be from another day: if one says something was done and it isn't listed here, don't redo it; ask.\n${fresh.map((i) => `- ${time(i.at)}: ${i.what}`).join("\n")}</done_recently>`;
}

export async function recentActionsLine(): Promise<string> {
  try {
    return formatActions((await getState<{ items: Item[] }>(KEY))?.items ?? []);
  } catch {
    return "";
  }
}
