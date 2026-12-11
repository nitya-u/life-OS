"use server";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { google } from "googleapis";
import { currentOwner } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { clientForAccount } from "@/lib/google/oauth";
import { graph } from "@/lib/microsoft/graph";
import { calendarChange, istWall } from "@/lib/brain/action-tools";
import { logAction } from "@/lib/brain/recent-actions";
import { planCalendarAccount } from "@/lib/life/calendar-push";
import { reflowSchedule } from "@/lib/life/reflow-run";
import { redactSensitive } from "@/lib/redact";

async function owner() {
  if (!(await currentOwner())) throw new Error("Not signed in");
}

const refresh = () => {
  revalidatePath("/", "layout");
};

const ist = (iso: string) => istWall(iso).slice(0, 16);
const say = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", weekday: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

export type MoveResult = { ok: true; message: string } | { ok: false; message: string; organiserOnly?: boolean };

/**
 * Drag and drop on the time grid. Meetings and time-blocked tasks move on their own calendar
 * (Google or Outlook; attendees get the update), Martha's plan blocks move in Haven and on the
 * calendar they were added to. Then Martha's other blocks re-fit around the new layout.
 */
export async function moveCalendarItem(input: { kind: "event" | "block" | "task"; id: string; starts_at: string; ends_at: string }): Promise<MoveResult> {
  await owner();
  const start = new Date(input.starts_at);
  const end = new Date(input.ends_at);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) return { ok: false, message: "That time doesn't look right." };
  const db = adminClient();
  const stamp = new Date().toISOString();
  try {
    if (input.kind === "block") {
      const { data: b } = await db.from("plan_blocks").select("id, title, google_event_id").eq("id", input.id).maybeSingle();
      if (!b) return { ok: false, message: "I couldn't find that block any more. Refresh and try again." };
      await db.from("plan_blocks").update({ starts_at: start.toISOString(), ends_at: end.toISOString(), parked: false, moved_at: stamp, moved_note: "You moved it" }).eq("id", b.id);
      if (b.google_event_id) {
        const acct = await planCalendarAccount();
        if (acct) {
          const cal = google.calendar({ version: "v3", auth: await clientForAccount(acct.id) });
          await cal.events.patch({ calendarId: "primary", eventId: b.google_event_id, requestBody: { start: { dateTime: start.toISOString(), timeZone: "Asia/Kolkata" }, end: { dateTime: end.toISOString(), timeZone: "Asia/Kolkata" } } }).catch(() => null);
        }
      }
      await logAction(`Calendar: Nitya moved plan block "${b.title}" to ${say(start.toISOString())}`);
      done();
      return { ok: true, message: `Moved "${b.title}" to ${say(start.toISOString())}.` };
    }

    const r = await calendarChange({ action: "move", event_id: input.id, start: ist(start.toISOString()), end: ist(end.toISOString()) });
    if (!/^Moved /.test(r)) return { ok: false, message: r };
    // A time-blocked task follows its event.
    const { data: ev } = await db.from("calendar_events").select("external_event_id").eq("id", input.id).maybeSingle();
    if (ev?.external_event_id) await db.from("task_blocks").update({ starts_at: start.toISOString(), ends_at: end.toISOString(), moved_at: stamp }).eq("external_event_id", ev.external_event_id);
    await logAction(`Calendar (Nitya dragged it): ${r}`);
    done();
    return { ok: true, message: r };
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/forbidden|organi[sz]er|403|insufficient|ErrorAccessDenied/i.test(msg)) return { ok: false, organiserOnly: true, message: "Only the organiser can move this one." };
    return { ok: false, message: `The calendar didn't take that: ${msg.slice(0, 160)}` };
  }
}

function done() {
  refresh();
  // Martha's blocks step out of the way of whatever just moved (no AI, calendar calls only).
  after(() => reflowSchedule().then(() => refresh()).catch((e) => console.error("reflow after drag", e)));
}

export type EventInsight = {
  title: string;
  starts_at: string;
  ends_at: string;
  account: string | null;
  business: string | null;
  location: string | null;
  description: string | null;
  joinUrl: string | null;
  openUrl: string | null;
  organiser: string | null;
  iOrganise: boolean | null;
  attendees: { email: string | null; name: string | null; response: string | null; known: { name: string; role: string | null; business: string | null } | null }[];
  mail: { subject: string; summary: string | null; at: string | null; threadId: string }[];
  notes: { title: string; at: string | null; url: string | null; gist: string | null } | null;
  task: { id: string; title: string; url: string | null } | null;
  plan: { reason: string | null; outcome: string | null; moved: string | null; tasks: string[] } | null;
};

type Att = { email?: string; name?: string | null; response?: string; self?: boolean; organizer?: boolean };

/** What's behind a calendar entry: invite details live from Google/Outlook, who's coming, recent mail with them, last meeting notes. No AI. */
export async function eventInsight(kind: "event" | "block" | "task", id: string): Promise<EventInsight | null> {
  await owner();
  const db = adminClient();

  if (kind === "block") {
    const { data: b } = await db.from("plan_blocks").select("title, starts_at, ends_at, reason, outcome, moved_note, task_ids").eq("id", id).maybeSingle();
    if (!b) return null;
    const ids = (b.task_ids as string[] | null) ?? [];
    const { data: ts } = ids.length ? await db.from("tasks").select("title").in("id", ids) : { data: [] };
    return {
      title: b.title,
      starts_at: b.starts_at,
      ends_at: b.ends_at,
      account: null,
      business: null,
      location: null,
      description: null,
      joinUrl: null,
      openUrl: null,
      organiser: null,
      iOrganise: true,
      attendees: [],
      mail: [],
      notes: null,
      task: null,
      plan: { reason: b.reason, outcome: b.outcome, moved: b.moved_note, tasks: (ts ?? []).map((t) => t.title) },
    };
  }

  const { data: ev } = await db
    .from("calendar_events")
    .select("id, external_event_id, title, starts_at, ends_at, location, attendees, businesses(name), calendars(external_calendar_id, account_id, connected_accounts(provider, external_account_id))")
    .eq("id", id)
    .maybeSingle();
  if (!ev) return null;
  const cal = ev.calendars as unknown as { external_calendar_id: string; account_id: string; connected_accounts: { provider: string; external_account_id: string } } | null;
  const att = ((ev.attendees as Att[] | null) ?? []).filter((a) => a.email || a.name);
  const otherEmails = att.filter((a) => !a.self && a.email).map((a) => a.email!.toLowerCase());

  // Live invite details (description, meeting link) aren't stored, so fetch them on open.
  const live = { description: null as string | null, joinUrl: null as string | null, openUrl: null as string | null, organiser: null as string | null, iOrganise: null as boolean | null };
  if (cal && ev.external_event_id) {
    try {
      if (cal.connected_accounts.provider === "google") {
        const g = google.calendar({ version: "v3", auth: await clientForAccount(cal.account_id) });
        const { data } = await g.events.get({ calendarId: cal.external_calendar_id, eventId: ev.external_event_id });
        live.description = data.description ?? null;
        live.joinUrl = data.hangoutLink ?? data.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")?.uri ?? null;
        live.openUrl = data.htmlLink ? `${data.htmlLink}${data.htmlLink.includes("?") ? "&" : "?"}authuser=${encodeURIComponent(cal.connected_accounts.external_account_id)}` : null;
        live.organiser = data.organizer?.displayName ?? data.organizer?.email ?? null;
        live.iOrganise = data.organizer?.self ?? null;
      } else {
        const data = await graph<{ bodyPreview?: string; onlineMeeting?: { joinUrl?: string } | null; webLink?: string; isOrganizer?: boolean; organizer?: { emailAddress?: { name?: string; address?: string } } }>(
          cal.account_id,
          `/me/events/${ev.external_event_id}?$select=bodyPreview,onlineMeeting,webLink,isOrganizer,organizer`,
        );
        live.description = data.bodyPreview ?? null;
        live.joinUrl = data.onlineMeeting?.joinUrl ?? null;
        live.openUrl = data.webLink ?? null;
        live.organiser = data.organizer?.emailAddress?.name ?? data.organizer?.emailAddress?.address ?? null;
        live.iOrganise = data.isOrganizer ?? null;
      }
    } catch {
      // Offline or revoked: show what's stored.
    }
  }
  if (!live.joinUrl && live.description) live.joinUrl = live.description.match(/https:\/\/[^\s"<>]*(zoom\.us\/j|meet\.google\.com|teams\.microsoft\.com\/l\/meetup-join)[^\s"<>]*/)?.[0] ?? null;
  const description = live.description
    ? redactSensitive(live.description.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/\n{3,}/g, "\n\n").trim()).slice(0, 900) || null
    : null;

  const since = new Date(Date.now() - 45 * 86_400_000).toISOString();
  const [{ data: people }, { data: msgs }, { data: notesById }, { data: tb }] = await Promise.all([
    otherEmails.length ? db.from("people").select("name, emails, role, businesses(name)").overlaps("emails", otherEmails) : Promise.resolve({ data: [] }),
    otherEmails.length
      ? db.from("messages").select("thread_id, sent_at, threads(id, subject, summary, is_bulk)").in("from_email", otherEmails).gte("sent_at", since).order("sent_at", { ascending: false }).limit(30)
      : Promise.resolve({ data: [] }),
    db.from("meeting_notes").select("title, meeting_at, doc_url, body_text").eq("calendar_event_id", ev.id).order("meeting_at", { ascending: false }).limit(1),
    ev.external_event_id ? db.from("task_blocks").select("tasks(id, title, external_id)").eq("external_event_id", ev.external_event_id).limit(1) : Promise.resolve({ data: [] }),
  ]);

  // Last time this meeting happened (same title), if this one has no notes yet.
  let note = (notesById ?? [])[0] ?? null;
  if (!note && ev.title && ev.title.length > 3) {
    const { data: prev } = await db.from("meeting_notes").select("title, meeting_at, doc_url, body_text").ilike("title", `%${ev.title.replace(/[%_]/g, "").slice(0, 60)}%`).lt("meeting_at", ev.starts_at).order("meeting_at", { ascending: false }).limit(1);
    note = (prev ?? [])[0] ?? null;
  }

  type P = { name: string; emails: string[]; role: string | null; businesses: { name: string } | null };
  const known = new Map<string, P>();
  for (const p of (people ?? []) as unknown as P[]) for (const e of p.emails) known.set(e.toLowerCase(), p);

  type M = { thread_id: string; sent_at: string; threads: { id: string; subject: string | null; summary: string | null; is_bulk: boolean } | null };
  const seen = new Set<string>();
  const mail: EventInsight["mail"] = [];
  for (const m of (msgs ?? []) as unknown as M[]) {
    if (!m.threads || m.threads.is_bulk || seen.has(m.thread_id)) continue;
    seen.add(m.thread_id);
    mail.push({ subject: m.threads.subject ?? "(no subject)", summary: m.threads.summary, at: m.sent_at, threadId: m.threads.id });
    if (mail.length >= 3) break;
  }

  const t = ((tb ?? []) as unknown as { tasks: { id: string; title: string; external_id: string | null } | null }[])[0]?.tasks ?? null;
  const gist = note?.body_text ? note.body_text.replace(/\s+/g, " ").trim().slice(0, 420) : null;

  return {
    title: ev.title ?? "(busy)",
    starts_at: ev.starts_at,
    ends_at: ev.ends_at,
    account: cal?.connected_accounts.external_account_id ?? null,
    business: (ev.businesses as unknown as { name: string } | null)?.name ?? null,
    location: ev.location,
    ...live,
    description,
    attendees: att
      .filter((a) => !a.self)
      .slice(0, 25)
      .map((a) => {
        const k = a.email ? known.get(a.email.toLowerCase()) : undefined;
        return { email: a.email ?? null, name: a.name ?? null, response: a.response ?? null, known: k ? { name: k.name, role: k.role, business: k.businesses?.name ?? null } : null };
      }),
    mail,
    notes: note ? { title: note.title, at: note.meeting_at, url: note.doc_url, gist } : null,
    task: t ? { id: t.id, title: t.title, url: t.external_id ? `https://app.clickup.com/t/${t.external_id}` : null } : null,
    plan: null,
  };
}
