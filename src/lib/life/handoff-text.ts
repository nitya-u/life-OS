/**
 * The context a teammate needs to act on a handed-off task, written out in full.
 * Teammates can't open Haven, so no Haven links: everything goes inline. Pure, so it's tested.
 */
export type HandoffInput = {
  title: string;
  details?: string | null;
  brief?: string | null;
  due?: string | null; // ISO
  quote?: string | null;
  source?: { kind: string; subject?: string | null; fromName?: string | null; fromEmail?: string | null; at?: string | null; excerpt?: string | null; others?: string[] } | null;
  clickupUrl?: string | null;
};

const HAVEN_LINK = /https?:\/\/(www\.)?nityaumat\.com\/[^\s)]*/gi;

/** Takes any Haven link out of text that goes to the team. */
export function stripHavenLinks(text: string): string {
  return text
    .replace(/\[[^\]]*\]\(https?:\/\/(www\.)?nityaumat\.com\/[^)]*\)/gi, "")
    .split("\n")
    .filter((line) => !/^\s*https?:\/\/(www\.)?nityaumat\.com\//i.test(line))
    .join("\n")
    .replace(HAVEN_LINK, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function day(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Calcutta" });
}

function clip(text: string, max: number) {
  const t = text.replace(/\s+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return t.length > max ? `${t.slice(0, max).replace(/\s+\S*$/, "")}…` : t;
}

/** Plain-text context block, used in the ClickUp description, the ClickUp comment and Slack. */
export function contextLines(h: HandoffInput, opts: { slack?: boolean } = {}): string[] {
  const b = (s: string) => (opts.slack ? `*${s}*` : s);
  const out: string[] = [];
  const s = h.source;
  if (s) {
    const who = [s.fromName, s.fromEmail && s.fromName ? `(${s.fromEmail})` : s.fromEmail].filter(Boolean).join(" ");
    const where = s.kind === "email" ? "Email" : s.kind === "slack" ? "Slack" : s.kind === "meeting" ? "Meeting" : s.kind;
    out.push(`${b("Where it came from:")} ${where}${who ? ` from ${who}` : ""}${s.at ? `, ${day(s.at)}` : ""}${s.subject ? `, "${s.subject}"` : ""}`);
    if (s.others?.length) out.push(`${b("Also on it:")} ${s.others.join(", ")}`);
  }
  if (h.details?.trim()) out.push(`${b("What's needed:")} ${clip(stripHavenLinks(h.details), 600)}`);
  if (h.quote?.trim()) out.push(`${b("The ask, in their words:")} "${clip(h.quote, 300)}"`);
  else if (s?.excerpt?.trim()) out.push(`${b("Latest message:")} "${clip(stripHavenLinks(s.excerpt), 500)}"`);
  if (h.due) out.push(`${b("Due:")} ${day(h.due)}`);
  return out;
}

/** The Slack DM to the teammate, from Nitya. */
export function handoffSlack(h: HandoffInput, first: string): string {
  const lines = [`Hi ${first}, can you take this on: *${h.title}*`];
  if (h.brief?.trim()) lines.push(stripHavenLinks(h.brief.trim()));
  lines.push("", ...contextLines(h, { slack: true }));
  if (h.clickupUrl) lines.push("", `It's in your ClickUp list: ${h.clickupUrl}`);
  lines.push("Please update me on the task (or here) when it's done.");
  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}

/** The ClickUp comment with the brief and the context. */
export function handoffComment(h: HandoffInput): string {
  const lines = [h.brief?.trim() ? stripHavenLinks(h.brief.trim()) : `Please take this on.`, "", ...contextLines(h), "", "(Please report back to Nitya here when done.)"];
  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}
