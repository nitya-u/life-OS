import type { gmail_v1 } from "googleapis";

/** Pure helpers for turning Gmail API payloads into what we store. No I/O here. */

export type Address = { name: string | null; email: string };

export type ParsedMessage = {
  externalId: string;
  threadId: string;
  subject: string | null;
  from: Address | null;
  to: Address[];
  cc: Address[];
  sentAt: Date;
  snippet: string | null;
  bodyText: string; // new content only, quoted history stripped (not yet redacted)
  labels: string[];
  isBulk: boolean;
};

export function header(msg: gmail_v1.Schema$Message, name: string): string | null {
  const h = msg.payload?.headers?.find((x) => x.name?.toLowerCase() === name.toLowerCase());
  return h?.value ?? null;
}

/** Parses `"Name" <a@b.com>, c@d.com` into addresses. Handles commas inside quotes. */
export function parseAddressList(value: string | null): Address[] {
  if (!value) return [];
  const parts: string[] = [];
  let cur = "";
  let inQuotes = false;
  let inAngle = false;
  for (const ch of value) {
    if (ch === '"') inQuotes = !inQuotes;
    if (ch === "<") inAngle = true;
    if (ch === ">") inAngle = false;
    if (ch === "," && !inQuotes && !inAngle) {
      parts.push(cur);
      cur = "";
    } else cur += ch;
  }
  parts.push(cur);
  return parts
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const m = p.match(/^(.*)<([^>]+)>\s*$/);
      if (m) {
        const name = m[1].trim().replace(/^"|"$/g, "").trim();
        return { name: name || null, email: m[2].trim().toLowerCase() };
      }
      return { name: null, email: p.replace(/^"|"$/g, "").toLowerCase() };
    })
    .filter((a) => a.email.includes("@"));
}

export function decodeBase64Url(data: string): string {
  return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}

function findPart(part: gmail_v1.Schema$MessagePart | undefined, mime: string): string | null {
  if (!part) return null;
  if (part.mimeType === mime && part.body?.data && !part.filename) return decodeBase64Url(part.body.data);
  for (const p of part.parts ?? []) {
    const found = findPart(p, mime);
    if (found) return found;
  }
  return null;
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<blockquote[\s\S]*?<\/blockquote>/gi, "") // quoted replies in HTML mail
    .replace(/<div class="gmail_quote"[\s\S]*$/i, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Keeps only what this message adds: drops "On ... wrote:" history, > quotes and forwarded headers. */
export function stripQuoted(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const next2 = line + " " + (lines[i + 1] ?? "");
    if (/^On .{5,200}wrote:\s*$/.test(line) || /^On .{5,200}wrote:\s*$/.test(next2.trim())) break;
    if (/^-{2,}\s*Original Message\s*-{2,}/i.test(line)) break;
    if (/^From: .+/.test(line) && /^(Sent|Date): .+/.test(lines[i + 1] ?? "")) break;
    if (/^>/.test(line)) continue;
    out.push(line);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

const BULK_LABELS = ["CATEGORY_PROMOTIONS", "CATEGORY_SOCIAL", "CATEGORY_FORUMS", "SPAM"];

/**
 * Newsletters and notifications. Mail delivered through one of our own Google Groups or
 * shared addresses (List-Id on an own domain, e.g. contact@sherpa.social) is real mail, not bulk.
 */
export function looksBulk(msg: gmail_v1.Schema$Message, from: Address | null, ownDomains: string[] = []): boolean {
  const labels = msg.labelIds ?? [];
  if (labels.some((l) => BULK_LABELS.includes(l))) return true;
  const listId = header(msg, "List-Id")?.toLowerCase() ?? "";
  const ownList = !!listId && ownDomains.some((d) => listId.includes(d));
  if (!ownList && (header(msg, "List-Unsubscribe") || listId)) return true;
  const precedence = header(msg, "Precedence")?.toLowerCase();
  if (precedence === "bulk" || precedence === "list" || precedence === "junk") return true;
  if (from && /^(no-?reply|do-?not-?reply|notifications?|mailer-daemon|newsletter)@/i.test(from.email)) return true;
  return false;
}

export function parseMessage(msg: gmail_v1.Schema$Message, ownDomains: string[] = []): ParsedMessage {
  const from = parseAddressList(header(msg, "From"))[0] ?? null;
  const plain = findPart(msg.payload, "text/plain");
  const html = plain ? null : findPart(msg.payload, "text/html");
  const raw = plain ?? (html ? htmlToText(html) : "");
  const dateHeader = header(msg, "Date");
  const sentAt = msg.internalDate
    ? new Date(Number(msg.internalDate))
    : dateHeader
      ? new Date(dateHeader)
      : new Date();
  return {
    externalId: msg.id!,
    threadId: msg.threadId!,
    subject: header(msg, "Subject"),
    from,
    to: parseAddressList(header(msg, "To")),
    cc: parseAddressList(header(msg, "Cc")),
    sentAt,
    snippet: msg.snippet ?? null,
    bodyText: stripQuoted(raw).slice(0, 20_000),
    labels: msg.labelIds ?? [],
    isBulk: looksBulk(msg, from, ownDomains),
  };
}
