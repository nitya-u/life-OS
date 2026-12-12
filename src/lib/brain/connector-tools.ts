import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { adminClient } from "../supabase/admin";
import { env } from "../env";
import { searchEverything } from "../search-index";
import { myAddresses, threadRecipients } from "../outbound/send";
import { editRecipients, recipientsLabel, type Recipients } from "../outbound/recipients";
import { listVault, revealVaultItem, saveVaultItem, VAULT_KINDS, type Via, type VaultKind } from "../vault/vault";

/**
 * Tools that reach across every connected account: all inboxes, all calendars, meeting notes,
 * ClickUp delegation, approve-first messages, Whoop and the vault. Shared by Haven chat,
 * voice calls and the Claude app connector (MCP).
 */

const str = { type: "string" } as const;
const nstr = { type: ["string", "null"] } as const;
const nint = { type: ["integer", "null"] } as const;
// A plain list (empty = none). Not nullable: strict tools may hold at most 16 union-typed params in total.
const list = { type: "array", items: { type: "string" } } as const;
function obj(properties: Record<string, unknown>) {
  return { type: "object" as const, properties, required: Object.keys(properties), additionalProperties: false };
}

export const CONNECTOR_TOOLS: Anthropic.Beta.BetaToolUnion[] = [
  {
    name: "search_inbox",
    description: "Search email across ALL of Nitya's inboxes (every Google and Outlook account, shared contact@ inboxes too), plus Slack and meeting notes. Returns threads with the account each arrived on.",
    strict: true,
    input_schema: obj({ query: str, account_email: { ...nstr, description: "Limit to one mailbox, or null for all" }, days: { ...nint, description: "Only the last N days, or null" } }),
  },
  {
    name: "read_thread",
    description: "Read a full conversation (email thread, Slack thread or meeting notes) by thread id from search_inbox.",
    strict: true,
    input_schema: obj({ thread_id: str }),
  },
  {
    name: "calendar",
    description: "Events across ALL of Nitya's calendars (every account) between two dates, inclusive, in IST.",
    strict: true,
    input_schema: obj({ from_date: { ...str, description: "YYYY-MM-DD" }, to_date: { ...str, description: "YYYY-MM-DD" } }),
  },
  {
    name: "meeting_notes",
    description: "Gemini meeting notes. With a query, finds notes that match; without, lists the most recent. Set include_text to get the full notes.",
    strict: true,
    input_schema: obj({ query: nstr, include_text: { type: "boolean" } }),
  },
  {
    name: "find_person",
    description: "Look up a client, team member or personal contact by name or email (from ClickUp's Team Directory and Clients, email history and Notion).",
    strict: true,
    input_schema: obj({ name_or_email: str }),
  },
  {
    name: "delegate_task",
    description:
      "Hand one of Nitya's tasks to a team member: it moves to their own ClickUp list (Nitya stays on it), and they get the brief with full context in ClickUp and on Slack. Tasks from Nitya's ClickUp list go to Rahela with a brief. Use find_person first if unsure who.",
    strict: true,
    input_schema: obj({ task_id: { ...str, description: "Haven task id" }, person_name: str, brief: { ...nstr, description: "What they should do, in Nitya's words, or null" } }),
  },
  {
    name: "draft_message",
    description:
      "Draft a message for Nitya to approve with one tap before it goes out: a Slack DM/channel message as Nitya, an email reply from the account the thread arrived on, a ClickUp comment, or a WhatsApp message (opens WhatsApp with the text filled in). Never claims it was sent. An email reply in a chain goes to EVERYONE on it (reply-all: sender + To + Cc, minus Nitya's own addresses); the result lists them, and you read them back. To change who gets it, call again with draft_id plus remove / add_to / add_cc.",
    strict: true,
    input_schema: obj({
      channel: { type: "string", enum: ["slack", "email", "clickup_comment", "whatsapp_link"] },
      to: { ...str, description: "Person or channel name, email address, ClickUp task id, or phone number with country code. For Slack, a person's name or email (several names joined by commas make one group DM). For an email reply in a thread, the main person (everyone else on the chain is kept too)." },
      body: str,
      thread_id: { ...nstr, description: "Haven thread id when replying to an email or Slack thread" },
      draft_id: { ...nstr, description: "Change an existing draft (its text and/or recipients) instead of making a new one; null for a new draft" },
      remove: { ...list, description: "Email only: addresses or names to take off the reply; [] for none" },
      add_to: { ...list, description: "Email only: addresses to add on To; [] for none" },
      add_cc: { ...list, description: "Email only: addresses to add on Cc; [] for none" },
    }),
  },
  {
    name: "health_today",
    description: "Nitya's latest Whoop recovery, sleep, strain and recent workouts.",
    strict: true,
    input_schema: obj({ days: { ...nint, description: "How many days back, default 7" } }),
  },
  {
    name: "vault_find",
    description: "Find personal documents in the Documents database in Nitya's Notion (passport, PAN, Aadhaar, bank accounts, insurance...). Set reveal to true only when he asks for the actual number.",
    strict: true,
    input_schema: obj({ query: nstr, reveal_id: { ...nstr, description: "Item id to reveal the number for, or null" } }),
  },
  {
    name: "vault_save",
    description: "Save a personal document number or details to the Documents database in Nitya's Notion when he shares one (passport, PAN, Aadhaar, bank account, licence, policy...). Never passwords, PINs, CVVs or one-time codes.",
    strict: true,
    input_schema: obj({
      kind: { type: "string", enum: [...VAULT_KINDS] },
      title: str,
      holder: nstr,
      number: nstr,
      details: nstr,
      expires_on: { ...nstr, description: "YYYY-MM-DD or null" },
    }),
  },
];

const CONNECTOR_TOOL_NAMES = new Set(CONNECTOR_TOOLS.map((t) => ("name" in t ? t.name : "")));
export const isConnectorTool = (name: string) => CONNECTOR_TOOL_NAMES.has(name);

type Input = Record<string, unknown>;
const clean = (s: string) => s.replace(/[%,()]/g, " ").trim();

function istRange(from: string, to: string) {
  return { lo: new Date(`${from}T00:00:00+05:30`).toISOString(), hi: new Date(`${to}T23:59:59+05:30`).toISOString() };
}

/** Runs a connector tool. Returns null when the name isn't one of these tools. */
export async function runConnectorTool(name: string, input: Input, ctx: { via: Via } = { via: "chat" }): Promise<string | null> {
  if (!isConnectorTool(name)) return null;
  const db = adminClient();
  switch (name) {
    case "search_inbox": {
      const q = clean(String(input.query ?? ""));
      const since = input.days ? new Date(Date.now() - Number(input.days) * 86400_000).toISOString() : null;
      let accountId: string | null = null;
      if (input.account_email) {
        const { data } = await db.from("connected_accounts").select("id").ilike("external_account_id", String(input.account_email)).maybeSingle();
        accountId = data?.id ?? null;
      }
      const hits = q ? await searchEverything(q, { limit: 12 }) : [];
      const msgIds = hits.filter((h) => h.source_table === "messages").map((h) => h.source_id);
      const { data: viaSearch } = msgIds.length ? await db.from("messages").select("thread_id").in("id", msgIds) : { data: [] };
      let tq = db
        .from("threads")
        .select("id, source, subject, summary, status, last_message_at, participants, connected_accounts(external_account_id), businesses(name)")
        .order("last_message_at", { ascending: false })
        .limit(15);
      const ids = [...new Set((viaSearch ?? []).map((m) => m.thread_id))];
      if (q) tq = ids.length ? tq.or(`id.in.(${ids.join(",")}),subject.ilike.%${q}%`) : tq.ilike("subject", `%${q}%`);
      if (accountId) tq = tq.eq("account_id", accountId);
      if (since) tq = tq.gte("last_message_at", since);
      const { data } = await tq;
      return JSON.stringify(
        (data ?? []).map((t) => ({
          thread_id: t.id,
          source: t.source,
          account: (t.connected_accounts as unknown as { external_account_id: string } | null)?.external_account_id,
          business: (t.businesses as unknown as { name: string } | null)?.name,
          subject: t.subject,
          summary: t.summary,
          status: t.status,
          last: t.last_message_at,
          with: ((t.participants as { name: string | null; email: string }[]) ?? []).slice(0, 4).map((p) => p.name ?? p.email),
        })),
      );
    }
    case "read_thread": {
      const id = String(input.thread_id);
      const [{ data: t }, { data: msgs }] = await Promise.all([
        db.from("threads").select("id, source, subject, summary, connected_accounts(external_account_id)").eq("id", id).maybeSingle(),
        db.from("messages").select("direction, from_name, from_email, to_emails, sent_at, body_text").eq("thread_id", id).order("sent_at").limit(40),
      ]);
      if (!t) return "No such thread.";
      return JSON.stringify({
        subject: t.subject,
        source: t.source,
        account: (t.connected_accounts as unknown as { external_account_id: string } | null)?.external_account_id,
        messages: (msgs ?? []).map((m) => ({ from: m.from_name ?? m.from_email, direction: m.direction, at: m.sent_at, text: (m.body_text ?? "").slice(0, 4000) })),
      });
    }
    case "calendar": {
      const { lo, hi } = istRange(String(input.from_date), String(input.to_date));
      const { data } = await db
        .from("calendar_events")
        .select("id, title, starts_at, ends_at, all_day, location, kind, status, attendees, calendars(summary, connected_accounts(external_account_id))")
        .lte("starts_at", hi)
        .gte("ends_at", lo)
        .neq("status", "cancelled")
        .order("starts_at")
        .limit(100);
      const fmt = (s: string | null) => (s ? new Intl.DateTimeFormat("en-GB", { timeZone: env.timezone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(s)) : null);
      return JSON.stringify(
        (data ?? []).map((e) => {
          const cal = e.calendars as unknown as { summary: string | null; connected_accounts: { external_account_id: string } | null } | null;
          return { event_id: e.id, title: e.title, start: fmt(e.starts_at), end: fmt(e.ends_at), all_day: e.all_day, kind: e.kind, where: e.location, calendar: cal?.summary, account: cal?.connected_accounts?.external_account_id, attendees: ((e.attendees as { email?: string }[]) ?? []).length };
        }),
      );
    }
    case "meeting_notes": {
      let q = db.from("meeting_notes").select("id, title, meeting_at, doc_url, thread_id, body_text, businesses(name)").order("meeting_at", { ascending: false }).limit(input.query ? 5 : 10);
      if (input.query) q = q.or(`title.ilike.%${clean(String(input.query))}%,body_text.ilike.%${clean(String(input.query))}%`);
      const { data } = await q;
      return JSON.stringify(
        (data ?? []).map((n) => ({ title: n.title, when: n.meeting_at, business: (n.businesses as unknown as { name: string } | null)?.name, link: n.doc_url, thread_id: n.thread_id, notes: input.include_text ? (n.body_text ?? "").slice(0, 8000) : (n.body_text ?? "").slice(0, 300) })),
      );
    }
    case "find_person": {
      const q = clean(String(input.name_or_email));
      const { data } = await db
        .from("people")
        .select("id, name, emails, role, is_team, can_delegate_to, clickup_user_id, slack_user_id, businesses(name)")
        .or(`name.ilike.%${q}%,emails.cs.{${q.toLowerCase()}}`)
        .limit(8);
      return JSON.stringify((data ?? []).map((p) => ({ ...p, businesses: undefined, business: (p.businesses as unknown as { name: string } | null)?.name })));
    }
    case "delegate_task": {
      const q = clean(String(input.person_name));
      const { data: people } = await db.from("people").select("id, name, clickup_user_id").ilike("name", `%${q}%`).not("clickup_user_id", "is", null).limit(3);
      if (!people?.length) return `I couldn't find ${input.person_name} in ClickUp's team directory.`;
      if (people.length > 1) return `More than one match: ${people.map((p) => p.name).join(", ")}. Which one?`;
      const { delegateTaskTo } = await import("../life/delegate");
      let taskId = String(input.task_id);
      if (!/^[0-9a-f-]{36}$/i.test(taskId)) {
        const { data: t } = await db.from("tasks").select("id").eq("external_id", taskId).maybeSingle();
        if (!t) return `I couldn't find task ${taskId} in Haven.`;
        taskId = t.id;
      }
      const note = await delegateTaskTo(taskId, people[0].id, (input.brief as string | null) ?? null);
      return `Handed to ${people[0].name}.${note}`;
    }
    case "draft_message": {
      const channel = String(input.channel);
      const edits = { remove: input.remove as string[] | null, addTo: input.add_to as string[] | null, addCc: input.add_cc as string[] | null };
      if (input.draft_id) {
        const { data: d } = await db.from("outbound_messages").select("id, channel, to_label, to_emails, cc_emails, status").eq("id", String(input.draft_id)).maybeSingle();
        if (!d || d.status === "sent") return "That draft isn't open any more. Make a new one.";
        const patch: Record<string, unknown> = { body: String(input.body), status: "draft" };
        let label = d.to_label as string;
        if (d.channel === "email" && (d.to_emails || edits.addTo?.length)) {
          const r = editRecipients({ to: (d.to_emails as string[]) ?? [], cc: (d.cc_emails as string[]) ?? [] }, edits, await myAddresses());
          if (!r.to.length) return "That would leave nobody to send to. Who should it go to?";
          Object.assign(patch, { to_emails: r.to, cc_emails: r.cc, target: r.to[0] });
          label = recipientsLabel(r);
          patch.to_label = label;
        }
        await db.from("outbound_messages").update(patch).eq("id", d.id);
        return `Draft updated, not sent (draft_id ${d.id}). It goes to: ${label}. Approve in Haven: ${env.appBaseUrl()}/?approve=${d.id}, or say "send it" after you read it back.`;
      }
      let target = String(input.to);
      let accountId: string | null = null;
      let threadRef: string | null = null;
      let recipients: Recipients | null = null;
      if (input.thread_id) {
        const { data: t } = await db.from("threads").select("id, account_id, external_id").eq("id", String(input.thread_id)).maybeSingle();
        accountId = t?.account_id ?? null;
        threadRef = t?.external_id ?? null;
        if (t && channel === "email") {
          const mine = await myAddresses();
          const base = await threadRecipients(t.id, mine);
          if (base) {
            // Whoever Martha named leads the To line; everyone else on the chain stays on.
            const named = target.includes("@") ? [target.toLowerCase()] : [];
            recipients = editRecipients(base, { ...edits, addTo: [...named, ...(edits.addTo ?? [])] }, mine);
            if (named.length && recipients.to.includes(named[0])) recipients.to = [named[0], ...recipients.to.filter((e) => e !== named[0])];
          }
        }
      } else if (channel === "email") {
        const mine = await myAddresses();
        recipients = editRecipients({ to: target.includes("@") ? [target] : [], cc: [] }, edits, mine);
        if (!recipients.to.length) recipients = null;
      }
      if (channel === "slack") {
        const { resolveSlackTarget } = await import("../slack/slack");
        const r = await resolveSlackTarget(target);
        if ("missing" in r) return `I couldn't find "${r.missing}" on Slack, so nothing was drafted. Check the name (or give their work email), or send it another way.`;
        target = r.target;
        if (!accountId) accountId = (await db.from("connected_accounts").select("id").eq("provider", "slack").eq("status", "active").limit(1).maybeSingle()).data?.id ?? null;
      }
      const label = recipients ? recipientsLabel(recipients) : String(input.to);
      const { data, error } = await db
        .from("outbound_messages")
        .insert({
          channel,
          account_id: accountId,
          to_label: label,
          target: recipients?.to[0] ?? target,
          thread_ref: threadRef,
          body: String(input.body),
          to_emails: recipients?.to ?? null,
          cc_emails: recipients?.cc ?? null,
        })
        .select("id")
        .single();
      if (error) throw error;
      // Written in the background (not while he's chatting or on a call): offer it on his phone with an Approve button.
      if (ctx.via !== "chat" && ctx.via !== "voice") {
        const { draftReadyPush } = await import("../app/nudges");
        await draftReadyPush(data.id, label, String(input.body));
      }
      return `Drafted, not sent (draft_id ${data.id}). It goes to: ${label}. Nitya can approve in Haven: ${env.appBaseUrl()}/?approve=${data.id}, or say "send it" after you read it back (including who it goes to).`;
    }
    case "health_today": {
      const days = Number(input.days ?? 7) || 7;
      const since = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 10);
      const [{ data: daily }, { data: workouts }] = await Promise.all([
        db.from("health_daily").select("day, recovery_pct, hrv_ms, resting_hr, sleep_hours, sleep_performance_pct, day_strain").gte("day", since).order("day", { ascending: false }),
        db.from("workouts").select("started_at, kind, sport, duration_min, strain, avg_hr, calories, source").gte("started_at", since).order("started_at", { ascending: false }).limit(20),
      ]);
      return JSON.stringify({ daily: daily ?? [], workouts: workouts ?? [] });
    }
    case "vault_find": {
      if (input.reveal_id) {
        try {
          return JSON.stringify(await revealVaultItem(String(input.reveal_id), ctx.via));
        } catch (e) {
          return String((e as Error).message);
        }
      }
      return JSON.stringify(await listVault((input.query as string | null) ?? undefined));
    }
    case "vault_save": {
      if (ctx.via === "mcp") return "Saving documents only works inside Haven.";
      try {
        const saved = await saveVaultItem(
          {
            kind: input.kind as VaultKind,
            title: String(input.title),
            holder: (input.holder as string | null) ?? null,
            number: (input.number as string | null) ?? null,
            details: (input.details as string | null) ?? null,
            expires_on: (input.expires_on as string | null) ?? null,
          },
          ctx.via,
        );
        return `Saved "${saved.title}" to Documents in Notion${saved.number_hint ? ` (ending ${saved.number_hint})` : ""}${saved.expires_on ? `; I'll remind you before ${saved.expires_on}` : ""}.`;
      } catch (e) {
        return String((e as Error).message);
      }
    }
  }
  return null;
}
