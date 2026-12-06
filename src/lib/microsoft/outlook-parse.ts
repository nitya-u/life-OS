import { stripQuoted, htmlToText, type Address } from "../google/gmail-parse";

/** The subset of a Graph message we request. */
export type GraphMessage = {
  id: string;
  conversationId: string;
  subject?: string | null;
  from?: { emailAddress?: { name?: string; address?: string } } | null;
  toRecipients?: { emailAddress?: { name?: string; address?: string } }[];
  ccRecipients?: { emailAddress?: { name?: string; address?: string } }[];
  receivedDateTime?: string;
  sentDateTime?: string;
  bodyPreview?: string;
  uniqueBody?: { contentType: "text" | "html"; content: string } | null;
  body?: { contentType: "text" | "html"; content: string } | null;
  internetMessageHeaders?: { name: string; value: string }[];
  categories?: string[];
  isDraft?: boolean;
  "@removed"?: unknown;
};

const addr = (r?: { emailAddress?: { name?: string; address?: string } } | null): Address | null =>
  r?.emailAddress?.address ? { name: r.emailAddress.name || null, email: r.emailAddress.address.toLowerCase() } : null;

function text(b?: { contentType: string; content: string } | null): string {
  if (!b?.content) return "";
  return b.contentType === "html" ? htmlToText(b.content) : b.content;
}

export function parseGraphMessage(m: GraphMessage) {
  const from = addr(m.from);
  const headers = new Map((m.internetMessageHeaders ?? []).map((h) => [h.name.toLowerCase(), h.value]));
  const precedence = headers.get("precedence")?.toLowerCase();
  const isBulk =
    headers.has("list-unsubscribe") ||
    headers.has("list-id") ||
    precedence === "bulk" ||
    precedence === "list" ||
    (!!from && /^(no-?reply|do-?not-?reply|notifications?|mailer-daemon|newsletter)@/i.test(from.email));
  // uniqueBody is Outlook's own "just the new part of this message"; fall back to stripping quotes.
  const fresh = text(m.uniqueBody) || stripQuoted(text(m.body));
  return {
    externalId: m.id,
    threadId: m.conversationId,
    subject: m.subject ?? null,
    from,
    to: (m.toRecipients ?? []).map(addr).filter((a): a is Address => !!a),
    cc: (m.ccRecipients ?? []).map(addr).filter((a): a is Address => !!a),
    sentAt: new Date(m.sentDateTime ?? m.receivedDateTime ?? Date.now()),
    snippet: m.bodyPreview ?? null,
    bodyText: fresh.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 20_000),
    labels: m.categories ?? [],
    isBulk,
  };
}
