import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { google } from "googleapis";
import { adminClient } from "../supabase/admin";
import { clientForAccount } from "../google/oauth";
import { graph } from "../microsoft/graph";
import { sendOutbound } from "../outbound/send";
import { getState, setState } from "../connectors/store";
import { logAction } from "./recent-actions";
import type { Via } from "../vault/vault";

/**
 * Tools that act in the world: send an approved draft or change the calendar.
 * When Nitya asks for the action directly Martha just does it; she asks first
 * only for things she's suggesting herself (prompt rule). None is offered to the Claude app
 * connector. Every success is logged to recent-actions so later turns know it happened.
 */

const str = { type: "string" } as const;
const nstr = { type: ["string", "null"] } as const;
function obj(properties: Record<string, unknown>) {
  return { type: "object" as const, properties, required: Object.keys(properties), additionalProperties: false };
}

export const ACTION_TOOLS: Anthropic.Beta.BetaToolUnion[] = [
  {
    name: "send_draft",
    description:
      "Send a message drafted with draft_message. Send straight away when Nitya directly asked you to send it (and said what it should say); if you wrote the wording yourself or he hasn't said to send, show him the draft first.",
    strict: true,
    input_schema: obj({ draft_id: str }),
  },
  {
    name: "calendar_change",
    description:
      "Create, move or cancel a calendar event on any of Nitya's calendars. Get event_id from the calendar tool. Times are IST as YYYY-MM-DDTHH:MM. For move, give the new start (end keeps the same length if null). For create, account_email picks the calendar (null = personal). To block time for tasks use schedule_tasks instead. Invitees get updates. Do it straight away when Nitya directly asked for this change; ask first only if you're suggesting it yourself or it would cancel/move a meeting with other people he didn't mention.",
    strict: true,
    input_schema: obj({
      action: { type: "string", enum: ["create", "move", "cancel"] },
      event_id: { ...nstr, description: "From the calendar tool; null for create" },
      title: nstr,
      start: { ...nstr, description: "YYYY-MM-DDTHH:MM in IST" },
      end: { ...nstr, description: "YYYY-MM-DDTHH:MM in IST, or null" },
      account_email: nstr,
      invite_emails: { anyOf: [{ type: "array", items: str }, { type: "null" }] },
    }),
  },
];

const NAMES = new Set(ACTION_TOOLS.map((t) => ("name" in t ? t.name : "")));
export const isActionTool = (name: string) => NAMES.has(name);

/** "2026-12-08T16:30" (IST) to an ISO instant. */
export function istInstant(local: string): string {
  const s = local.length === 16 ? `${local}:00` : local.slice(0, 19);
  const d = new Date(`${s}+05:30`);
  if (Number.isNaN(d.getTime())) throw new Error(`Bad time "${local}"; use YYYY-MM-DDTHH:MM`);
  return d.toISOString();
}

/** ISO instant to IST wall-clock "YYYY-MM-DDTHH:MM:SS" (for APIs that take a time zone separately). */
export function istWall(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 5.5 * 3600_000);
  return d.toISOString().slice(0, 19);
}

const say = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

export async function calendarChange(input: Record<string, unknown>): Promise<string> {
  const db = adminClient();
  const action = String(input.action);
  if (action === "create") {
    if (!input.start || !input.title) return "I need a title and a start time to add an event.";
    const startIso = istInstant(String(input.start));
    const endIso = input.end ? istInstant(String(input.end)) : new Date(new Date(startIso).getTime() + 30 * 60_000).toISOString();
    let acctQ = db.from("connected_accounts").select("id, provider, external_account_id, businesses(slug)").eq("status", "active").in("provider", ["google", "microsoft"]);
    if (input.account_email) acctQ = acctQ.ilike("external_account_id", String(input.account_email));
    const { data: accts } = await acctQ;
    const acct = input.account_email ? accts?.[0] : (accts ?? []).find((a) => (a.businesses as unknown as { slug: string } | null)?.slug === "personal" && a.provider === "google") ?? accts?.[0];
    if (!acct) return "I couldn't find that calendar account.";
    const invites = ((input.invite_emails as string[] | null) ?? []).filter((e) => e.includes("@"));
    const dupKey = `calendar.lastCreate`;
    const sig = `${acct.id}|${input.title}|${startIso}`;
    const last = await getState<{ sig: string; at: number }>(dupKey);
    if (last && last.sig === sig && Date.now() - last.at < 2 * 60_000) return `"${input.title}" is already on the calendar.`;
    await setState(dupKey, { sig, at: Date.now() });
    if (acct.provider === "google") {
      const cal = google.calendar({ version: "v3", auth: await clientForAccount(acct.id) });
      await cal.events.insert({
        calendarId: "primary",
        sendUpdates: invites.length ? "all" : "none",
        requestBody: { summary: String(input.title), start: { dateTime: startIso, timeZone: "Asia/Kolkata" }, end: { dateTime: endIso, timeZone: "Asia/Kolkata" }, attendees: invites.map((email) => ({ email })) },
      });
    } else {
      await graph(acct.id, "/me/events", {
        method: "POST",
        body: {
          subject: String(input.title),
          start: { dateTime: istWall(startIso), timeZone: "India Standard Time" },
          end: { dateTime: istWall(endIso), timeZone: "India Standard Time" },
          attendees: invites.map((address) => ({ emailAddress: { address }, type: "required" })),
        },
      });
    }
    return `Added "${input.title}" on ${say(startIso)} to ${acct.external_account_id}${invites.length ? `, invites sent to ${invites.join(", ")}` : ""}.`;
  }

  if (!input.event_id) return "Which event? Look it up with the calendar tool first.";
  const { data: ev } = await db
    .from("calendar_events")
    .select("id, external_event_id, title, starts_at, ends_at, attendees, calendars(external_calendar_id, account_id, connected_accounts(provider, external_account_id))")
    .eq("id", String(input.event_id))
    .maybeSingle();
  if (!ev) return "I couldn't find that event. Look it up again with the calendar tool.";
  const cal = ev.calendars as unknown as { external_calendar_id: string; account_id: string; connected_accounts: { provider: string; external_account_id: string } };
  const provider = cal.connected_accounts.provider;
  const others = ((ev.attendees as { self?: boolean }[]) ?? []).filter((a) => !a.self).length;

  if (action === "cancel") {
    if (provider === "google") {
      const g = google.calendar({ version: "v3", auth: await clientForAccount(cal.account_id) });
      await g.events.delete({ calendarId: cal.external_calendar_id, eventId: ev.external_event_id, sendUpdates: others ? "all" : "none" });
    } else {
      try {
        await graph(cal.account_id, `/me/events/${ev.external_event_id}/cancel`, { method: "POST", body: { comment: "" } });
      } catch {
        await graph(cal.account_id, `/me/events/${ev.external_event_id}`, { method: "DELETE" });
      }
    }
    await db.from("calendar_events").delete().eq("id", ev.id);
    return `Cancelled "${ev.title}" (${say(ev.starts_at)})${others ? ", and let the other attendees know" : ""}.`;
  }

  // move
  if (!input.start) return "When should it move to?";
  const startIso = istInstant(String(input.start));
  const length = new Date(ev.ends_at).getTime() - new Date(ev.starts_at).getTime();
  const endIso = input.end ? istInstant(String(input.end)) : new Date(new Date(startIso).getTime() + (length > 0 ? length : 30 * 60_000)).toISOString();
  if (provider === "google") {
    const g = google.calendar({ version: "v3", auth: await clientForAccount(cal.account_id) });
    await g.events.patch({
      calendarId: cal.external_calendar_id,
      eventId: ev.external_event_id,
      sendUpdates: others ? "all" : "none",
      requestBody: { start: { dateTime: startIso, timeZone: "Asia/Kolkata" }, end: { dateTime: endIso, timeZone: "Asia/Kolkata" }, ...(input.title ? { summary: String(input.title) } : {}) },
    });
  } else {
    await graph(cal.account_id, `/me/events/${ev.external_event_id}`, {
      method: "PATCH",
      body: { start: { dateTime: istWall(startIso), timeZone: "India Standard Time" }, end: { dateTime: istWall(endIso), timeZone: "India Standard Time" }, ...(input.title ? { subject: String(input.title) } : {}) },
    });
  }
  await db.from("calendar_events").update({ starts_at: startIso, ends_at: endIso, updated_at: new Date().toISOString() }).eq("id", ev.id);
  return `Moved "${ev.title}" to ${say(startIso)}${others ? "; attendees were sent the update" : ""}.`;
}

export async function runActionTool(name: string, input: Record<string, unknown>, via: Via): Promise<string | null> {
  if (!isActionTool(name)) return null;
  if (via === "mcp") return "That only works inside Haven.";
  try {
    switch (name) {
      case "send_draft": {
        const r = await sendOutbound(String(input.draft_id));
        if (r.status === "sent" && r.detail !== "Already sent") await logAction(`Sent draft ${input.draft_id}: ${r.detail}`);
        return r.link ? `${r.detail}: ${r.link}` : r.detail;
      }
      case "calendar_change": {
        const r = await calendarChange(input);
        if (/^(Added|Cancelled|Moved) /.test(r)) await logAction(`Calendar: ${r}`);
        return r;
      }
    }
  } catch (e) {
    return `That didn't work: ${String((e as Error).message ?? e).slice(0, 300)}`;
  }
  return null;
}
