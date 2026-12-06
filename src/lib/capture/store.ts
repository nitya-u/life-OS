import "server-only";
import { adminClient } from "../supabase/admin";
import { redactSensitive } from "../redact";
import { indexItem } from "../search-index";
import type { ParsedMessage } from "../google/gmail-parse";

export type CaptureAccount = {
  id: string;
  external_account_id: string; // mailbox address
  business_id: string | null;
  send_as: string[];
};

async function businessForDomains(emails: string[]): Promise<string | null> {
  const domains = [...new Set(emails.map((e) => e.split("@")[1]).filter(Boolean))];
  if (!domains.length) return null;
  const { data } = await adminClient().from("businesses").select("id").overlaps("domains", domains).limit(1);
  return data?.[0]?.id ?? null;
}

/**
 * Stores one email conversation (Gmail thread or Outlook conversation) and any messages
 * not seen before. Text is redacted before it is written. Returns the number of new messages.
 */
export async function storeConversation(
  account: CaptureAccount,
  source: "gmail" | "outlook",
  externalThreadId: string,
  parsed: ParsedMessage[],
  opts: { replaceParticipants?: boolean } = {},
): Promise<number> {
  if (!parsed.length) return 0;
  const db = adminClient();
  parsed = [...parsed].sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime());

  const me = new Set([account.external_account_id, ...account.send_as].map((e) => e.toLowerCase()));
  const isOutbound = (m: ParsedMessage) => !!m.from && me.has(m.from.email);
  const participants = new Map<string, { name: string | null; email: string }>();
  for (const m of parsed) for (const a of [m.from, ...m.to, ...m.cc]) if (a && !me.has(a.email)) participants.set(a.email, a);

  const { data: existingThread } = await db
    .from("threads")
    .select("id, subject, participants, last_message_at, business_id")
    .eq("source", source)
    .eq("account_id", account.id)
    .eq("external_id", externalThreadId)
    .maybeSingle();

  if (existingThread && !opts.replaceParticipants) {
    for (const p of (existingThread.participants as { name: string | null; email: string }[]) ?? []) {
      if (!participants.has(p.email)) participants.set(p.email, p);
    }
  }

  const last = parsed[parsed.length - 1];
  const lastAt =
    existingThread?.last_message_at && new Date(existingThread.last_message_at) > last.sentAt
      ? existingThread.last_message_at
      : last.sentAt.toISOString();
  const isBulk = parsed.every((m) => m.isBulk || isOutbound(m)) && parsed.some((m) => m.isBulk);
  const businessId = existingThread?.business_id ?? (await businessForDomains([...participants.keys()])) ?? account.business_id;
  const subject = existingThread?.subject ?? redactSensitive(parsed[0].subject);

  const { data: threadRow, error: threadErr } = await db
    .from("threads")
    .upsert(
      {
        source,
        account_id: account.id,
        external_id: externalThreadId,
        subject,
        business_id: businessId,
        participants: [...participants.values()],
        is_bulk: isBulk,
        last_message_at: lastAt,
      },
      { onConflict: "source,account_id,external_id" },
    )
    .select("id")
    .single();
  if (threadErr) throw threadErr;

  const { data: existing } = await db.from("messages").select("external_id").eq("thread_id", threadRow.id);
  const seen = new Set((existing ?? []).map((r) => r.external_id));
  const fresh = parsed.filter((m) => !seen.has(m.externalId));
  if (!fresh.length) return 0;

  // Upsert-ignore: a parallel sync may have stored the same message a moment ago.
  const { data: inserted, error } = await db
    .from("messages")
    .upsert(
      fresh.map((m) => ({
        thread_id: threadRow.id,
        external_id: m.externalId,
        direction: isOutbound(m) ? "outbound" : "inbound",
        from_email: m.from?.email ?? null,
        from_name: m.from?.name ?? null,
        to_emails: m.to.map((a) => a.email),
        cc_emails: m.cc.map((a) => a.email),
        sent_at: m.sentAt.toISOString(),
        snippet: redactSensitive(m.snippet),
        body_text: redactSensitive(m.bodyText),
        labels: m.labels,
        // Bulk mail is kept for search but never sent to Claude for task extraction.
        extraction_status: m.isBulk ? "skipped" : "pending",
      })),
      { onConflict: "thread_id,external_id", ignoreDuplicates: true },
    )
    .select("id, sent_at, body_text, from_name, from_email");
  if (error) throw error;

  for (const row of inserted ?? []) {
    await indexItem({
      source: "messages",
      sourceId: row.id,
      businessId,
      occurredAt: row.sent_at,
      text: `Email: ${subject ?? "(no subject)"}\nFrom: ${row.from_name ?? ""} <${row.from_email ?? ""}>\nTo inbox: ${account.external_account_id}\n\n${row.body_text ?? ""}`,
    });
  }
  return inserted?.length ?? 0;
}

/** Email domains of every business, so mail to our own group/shared addresses isn't treated as a mailing list. */
export async function ownDomains(): Promise<string[]> {
  const { data } = await adminClient().from("businesses").select("domains");
  return (data ?? []).flatMap((b) => b.domains as string[]);
}
