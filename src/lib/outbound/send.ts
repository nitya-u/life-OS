import "server-only";
import { google } from "googleapis";
import { adminClient } from "../supabase/admin";
import { clientForAccount } from "../google/oauth";
import { graph, mailboxRoot } from "../microsoft/graph";
import { postAsNitya, resolveSlackTarget } from "../slack/slack";
import { commentOnTask } from "../clickup/sync";
import { parseAddressList } from "../google/gmail-parse";
import { mergeRecipients, replyAllRecipients, type Recipients } from "./recipients";

export type Outbound = {
  id: string;
  channel: "slack" | "email" | "whatsapp_link" | "clickup_comment";
  account_id: string | null;
  to_label: string;
  target: string;
  thread_ref: string | null;
  body: string;
  status: string;
  to_emails?: string[] | null;
  cc_emails?: string[] | null;
};

/** Every address Nitya sends as, across all mail accounts (so reply-all never copies himself). */
export async function myAddresses(): Promise<Set<string>> {
  const { data } = await adminClient().from("connected_accounts").select("external_account_id, send_as").in("provider", ["google", "microsoft"]);
  const mine = new Set<string>();
  for (const a of data ?? []) {
    if (a.external_account_id?.includes("@")) mine.add(a.external_account_id.toLowerCase());
    for (const s of (a.send_as as string[] | null) ?? []) mine.add(s.toLowerCase());
  }
  return mine;
}

/**
 * Reply-all recipients for a Haven thread. Starts from the last message, and also keeps
 * everyone on the last message someone else sent, so a reply that went to one person
 * (Nitya's or an earlier Martha draft) doesn't shrink the chain for good.
 */
export async function threadRecipients(threadId: string, mine?: Set<string>): Promise<Recipients | null> {
  const { data: msgs } = await adminClient()
    .from("messages")
    .select("direction, from_email, to_emails, cc_emails")
    .eq("thread_id", threadId)
    .order("sent_at", { ascending: false })
    .limit(20);
  if (!msgs?.length) return null;
  const me = mine ?? (await myAddresses());
  const of = (m: (typeof msgs)[number]) =>
    replyAllRecipients({ from: m.from_email, to: (m.to_emails as string[]) ?? [], cc: (m.cc_emails as string[]) ?? [], fromMe: m.direction === "outbound" }, me);
  const last = of(msgs[0]);
  const lastIn = msgs.find((m) => m.direction === "inbound");
  return lastIn && lastIn !== msgs[0] ? mergeRecipients(last, of(lastIn)) : last;
}

const toGraph = (l: string[]) => l.map((address) => ({ emailAddress: { address } }));

/** wa.me link with the text filled in. WhatsApp has no compliant API for personal chats, so Nitya taps send herself. */
export function whatsappLink(phone: string, text: string) {
  const digits = phone.replace(/[^\d]/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

function encodeHeader(v: string) {
  return /^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v).toString("base64")}?=`;
}

export function buildRawEmail(o: { from: string; to: string; cc?: string | null; subject: string; body: string; inReplyTo?: string | null; references?: string | null }) {
  const lines = [
    `From: ${o.from}`,
    `To: ${o.to}`,
    ...(o.cc ? [`Cc: ${o.cc}`] : []),
    `Subject: ${encodeHeader(o.subject)}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
  ];
  if (o.inReplyTo) lines.push(`In-Reply-To: ${o.inReplyTo}`, `References: ${[o.references, o.inReplyTo].filter(Boolean).join(" ")}`);
  const mime = `${lines.join("\r\n")}\r\n\r\n${Buffer.from(o.body).toString("base64").replace(/(.{76})/g, "$1\r\n")}`;
  return Buffer.from(mime).toString("base64url");
}

async function defaultMailAccount() {
  const { data } = await adminClient()
    .from("connected_accounts")
    .select("id, provider, external_account_id, mailbox_type, businesses!inner(slug)")
    .eq("businesses.slug", "personal")
    .eq("provider", "google")
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  return data;
}

async function sendEmail(o: Outbound): Promise<string> {
  const db = adminClient();
  const acct = o.account_id
    ? (await db.from("connected_accounts").select("id, provider, external_account_id, mailbox_type").eq("id", o.account_id).single()).data
    : await defaultMailAccount();
  if (!acct) throw new Error("No mailbox to send from");

  if (acct.provider === "microsoft") {
    const root = mailboxRoot(acct as { mailbox_type: string; external_account_id: string });
    if (o.thread_ref) {
      const { data: t } = await db.from("threads").select("id").eq("account_id", acct.id).eq("external_id", o.thread_ref).maybeSingle();
      const { data: last } = t
        ? await db.from("messages").select("external_id").eq("thread_id", t.id).order("sent_at", { ascending: false }).limit(1).maybeSingle()
        : { data: null };
      if (last && t) {
        const r = o.to_emails?.length ? { to: o.to_emails, cc: o.cc_emails ?? [] } : await threadRecipients(t.id);
        // replyAll keeps the chain; the explicit list is what Nitya saw (and maybe edited) on the draft.
        const message = r?.to.length ? { toRecipients: toGraph(r.to), ccRecipients: toGraph(r.cc) } : undefined;
        await graph(acct.id, `${root}/messages/${last.external_id}/replyAll`, { method: "POST", body: { comment: o.body, ...(message ? { message } : {}) } });
        return `Replied from ${acct.external_account_id} to ${[...(r?.to ?? []), ...(r?.cc ?? [])].join(", ") || "everyone on the thread"}`;
      }
    }
    await graph(acct.id, `${root}/sendMail`, {
      method: "POST",
      body: {
        message: {
          subject: subjectFor(o),
          body: { contentType: "Text", content: o.body },
          toRecipients: toGraph(o.to_emails?.length ? o.to_emails : [o.target]),
          ccRecipients: toGraph(o.cc_emails ?? []),
        },
      },
    });
    return `Sent from ${acct.external_account_id}`;
  }

  const gmail = google.gmail({ version: "v1", auth: await clientForAccount(acct.id) });
  let subject = subjectFor(o);
  let inReplyTo: string | null = null;
  let references: string | null = null;
  let to = o.to_emails?.length ? o.to_emails.join(", ") : o.target;
  let cc = o.cc_emails?.length ? o.cc_emails.join(", ") : "";
  if (o.thread_ref) {
    const thread = await gmail.users.threads.get({
      userId: "me",
      id: o.thread_ref,
      format: "metadata",
      metadataHeaders: ["Message-ID", "References", "Subject", "From", "Reply-To", "To", "Cc"],
    });
    const msgs = thread.data.messages ?? [];
    const last = msgs[msgs.length - 1];
    const h = (n: string) => last?.payload?.headers?.find((x) => x.name?.toLowerCase() === n.toLowerCase())?.value ?? null;
    inReplyTo = h("Message-ID");
    references = h("References");
    const s = h("Subject") ?? "";
    subject = /^re:/i.test(s) ? s : `Re: ${s}`;
    if (!o.to_emails?.length) {
      // Older drafts without a saved list: reply-all from the last message's headers.
      const mine = await myAddresses();
      const emails = (v: string | null) => parseAddressList(v).map((a) => a.email);
      const r = replyAllRecipients({ from: h("From"), replyTo: emails(h("Reply-To"))[0] ?? null, to: emails(h("To")), cc: emails(h("Cc")) }, mine);
      if (r.to.length) {
        to = r.to.join(", ");
        cc = r.cc.join(", ");
      } else if (!to.includes("@")) to = h("Reply-To") ?? h("From") ?? to;
    }
  }
  const raw = buildRawEmail({ from: acct.external_account_id, to, cc, subject, body: o.body, inReplyTo, references });
  await gmail.users.messages.send({ userId: "me", requestBody: { raw, threadId: o.thread_ref ?? undefined } });
  return `Sent from ${acct.external_account_id} to ${[to, cc].filter(Boolean).join(", ")}`;
}

function subjectFor(o: Outbound) {
  const first = o.body.split("\n")[0].trim();
  return first.length > 3 && first.length < 70 ? first : `A note from Nitya`;
}

/**
 * Sends one approved message. Called only from Nitya's own tap (or chat "send it").
 * WhatsApp returns a link for her to open instead of sending.
 */
export async function sendOutbound(id: string): Promise<{ status: string; detail: string; link?: string }> {
  const db = adminClient();
  const { data: o } = await db.from("outbound_messages").select("*").eq("id", id).single<Outbound>();
  if (!o) throw new Error("Message not found");
  if (o.status === "sent") return { status: "sent", detail: "Already sent" };
  if (o.status === "discarded") throw new Error("This draft was discarded");
  // Claim it first, so a repeated request (double tap, a voice retry) can't send it twice.
  const { data: claimed } = await db.from("outbound_messages").update({ status: "approved" }).eq("id", id).in("status", ["draft", "failed"]).select("id");
  if (!claimed?.length) return { status: o.status, detail: "Already being sent" };
  try {
    let detail: string;
    let link: string | undefined;
    switch (o.channel) {
      case "slack": {
        // A reply in an existing Slack conversation goes back into that thread ("channel:ts").
        const [ref, ts] = o.thread_ref?.includes(":") ? o.thread_ref.split(":") : [o.target, undefined];
        let chan = ref;
        // Older drafts may hold a name instead of an id: look the person up now.
        if (!o.thread_ref?.includes(":")) {
          const r = await resolveSlackTarget(chan);
          if ("missing" in r) throw new Error(`Couldn't find "${r.missing}" on Slack`);
          chan = r.target;
        }
        await postAsNitya(chan, o.body, chan.startsWith("D") ? undefined : ts);
        detail = `Sent on Slack to ${o.to_label}`;
        break;
      }
      case "email":
        detail = await sendEmail(o);
        break;
      case "clickup_comment":
        await commentOnTask(o.target, o.body);
        detail = "Comment added in ClickUp";
        break;
      case "whatsapp_link":
        link = whatsappLink(o.target, o.body);
        detail = "Open WhatsApp to send";
        break;
    }
    await db.from("outbound_messages").update({ status: "sent", sent_at: new Date().toISOString(), error: null }).eq("id", id);
    return { status: "sent", detail, link };
  } catch (e) {
    const error = String((e as Error).message ?? e).slice(0, 400);
    await db.from("outbound_messages").update({ status: "failed", error }).eq("id", id);
    throw new Error(error);
  }
}
