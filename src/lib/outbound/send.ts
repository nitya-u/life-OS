import "server-only";
import { google } from "googleapis";
import { adminClient } from "../supabase/admin";
import { clientForAccount } from "../google/oauth";
import { graph, mailboxRoot } from "../microsoft/graph";
import { postAsNitya } from "../slack/slack";
import { commentOnTask } from "../clickup/sync";

export type Outbound = {
  id: string;
  channel: "slack" | "email" | "whatsapp_link" | "clickup_comment";
  account_id: string | null;
  to_label: string;
  target: string;
  thread_ref: string | null;
  body: string;
  status: string;
};

/** wa.me link with the text filled in. WhatsApp has no compliant API for personal chats, so Nitya taps send herself. */
export function whatsappLink(phone: string, text: string) {
  const digits = phone.replace(/[^\d]/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

function encodeHeader(v: string) {
  return /^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v).toString("base64")}?=`;
}

export function buildRawEmail(o: { from: string; to: string; subject: string; body: string; inReplyTo?: string | null; references?: string | null }) {
  const lines = [
    `From: ${o.from}`,
    `To: ${o.to}`,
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
        ? await db.from("messages").select("external_id").eq("thread_id", t.id).eq("direction", "inbound").order("sent_at", { ascending: false }).limit(1).maybeSingle()
        : { data: null };
      if (last) {
        await graph(acct.id, `${root}/messages/${last.external_id}/reply`, { method: "POST", body: { comment: o.body } });
        return `Replied from ${acct.external_account_id}`;
      }
    }
    await graph(acct.id, `${root}/sendMail`, {
      method: "POST",
      body: { message: { subject: subjectFor(o), body: { contentType: "Text", content: o.body }, toRecipients: [{ emailAddress: { address: o.target } }] } },
    });
    return `Sent from ${acct.external_account_id}`;
  }

  const gmail = google.gmail({ version: "v1", auth: await clientForAccount(acct.id) });
  let subject = subjectFor(o);
  let inReplyTo: string | null = null;
  let references: string | null = null;
  let to = o.target;
  if (o.thread_ref) {
    const thread = await gmail.users.threads.get({ userId: "me", id: o.thread_ref, format: "metadata", metadataHeaders: ["Message-ID", "References", "Subject", "From", "Reply-To"] });
    const msgs = thread.data.messages ?? [];
    const last = msgs[msgs.length - 1];
    const h = (n: string) => last?.payload?.headers?.find((x) => x.name?.toLowerCase() === n.toLowerCase())?.value ?? null;
    inReplyTo = h("Message-ID");
    references = h("References");
    const s = h("Subject") ?? "";
    subject = /^re:/i.test(s) ? s : `Re: ${s}`;
    if (!to.includes("@")) to = h("Reply-To") ?? h("From") ?? to;
  }
  const raw = buildRawEmail({ from: acct.external_account_id, to, subject, body: o.body, inReplyTo, references });
  await gmail.users.messages.send({ userId: "me", requestBody: { raw, threadId: o.thread_ref ?? undefined } });
  return `Sent from ${acct.external_account_id}`;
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
        const [chan, ts] = o.thread_ref?.includes(":") ? o.thread_ref.split(":") : [o.target, undefined];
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
