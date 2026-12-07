import "server-only";
import { google } from "googleapis";
import { adminClient } from "../supabase/admin";
import { clientForAccount, isAuthRevoked } from "../google/oauth";
import { redactSensitive } from "../redact";
import { indexItem } from "../search-index";
import { getState, setState } from "../connectors/store";

const MAX_CHARS = 40_000;

/** "Weekly sync - 2026/12/05 10:58 GMT+05:30 - Notes by Gemini" → { title, at } */
export function parseGeminiTitle(name: string): { title: string; at: string | null } {
  const m = name.match(/^(.*?)\s*[-–]\s*(\d{4})\/(\d{2})\/(\d{2})\s+(\d{1,2}):(\d{2})\s*(?:(GMT|UTC)([+-]\d{1,2})(?::?(\d{2}))?|([A-Z]{2,5}))?\s*[-–]\s*Notes by Gemini\s*$/i);
  if (!m) return { title: name.replace(/\s*[-–]?\s*Notes by Gemini\s*$/i, "").trim() || name, at: null };
  const [, title, y, mo, d, h, mi, , offH, offM] = m;
  const sign = offH?.startsWith("-") ? "-" : "+";
  const hh = offH ? String(Math.abs(Number(offH))).padStart(2, "0") : "05";
  const mm = offH ? (offM ?? "00").padStart(2, "0") : "30"; // no offset given: Nitya is in IST
  const at = new Date(`${y}-${mo}-${d}T${h.padStart(2, "0")}:${mi}:00${offH ? sign : "+"}${hh}:${mm}`);
  return { title: title.trim(), at: Number.isNaN(at.getTime()) ? null : at.toISOString() };
}

/**
 * Picks up "Notes by Gemini" docs that Google Meet saves to each connected Google account's Drive,
 * stores them as a "meeting" conversation so the normal task extraction runs on them, and indexes
 * them for search. Links each note to the matching calendar event when there is one.
 */
export async function syncMeetingNotes(accountId: string): Promise<number> {
  const db = adminClient();
  const { data: acct } = await db.from("connected_accounts").select("id, business_id, external_account_id").eq("id", accountId).single();
  if (!acct) return 0;
  const drive = google.drive({ version: "v3", auth: await clientForAccount(accountId) });
  const cursorKey = `meetings.cursor.${accountId}`;
  const cursor = await getState<{ modifiedAfter: string }>(cursorKey);
  const since = cursor?.modifiedAfter ?? new Date(Date.now() - 7 * 86400_000).toISOString(); // first run: last week only (Nitya, 7 Dec)
  const started = new Date().toISOString();

  let added = 0;
  let pageToken: string | undefined;
  do {
    const res = await drive.files.list({
      q: `mimeType = 'application/vnd.google-apps.document' and name contains 'Notes by Gemini' and modifiedTime > '${since}' and trashed = false`,
      fields: "nextPageToken, files(id, name, modifiedTime, createdTime, webViewLink)",
      pageSize: 50,
      pageToken,
      includeItemsFromAllDrives: true,
      supportsAllDrives: true,
      corpora: "allDrives",
    });
    for (const f of res.data.files ?? []) {
      if (!f.id || !f.name) continue;
      const { data: seen } = await db.from("meeting_notes").select("id").eq("drive_file_id", f.id).maybeSingle();
      const exported = await drive.files.export({ fileId: f.id, mimeType: "text/plain" }, { responseType: "text" });
      const body = redactSensitive(String(exported.data ?? "")).slice(0, MAX_CHARS);
      const { title, at } = parseGeminiTitle(f.name);
      const meetingAt = at ?? f.createdTime ?? new Date().toISOString();

      // Matching calendar event: same start within 45 minutes and a similar title.
      const lo = new Date(new Date(meetingAt).getTime() - 45 * 60_000).toISOString();
      const hi = new Date(new Date(meetingAt).getTime() + 45 * 60_000).toISOString();
      const { data: events } = await db.from("calendar_events").select("id, title, business_id").gte("starts_at", lo).lte("starts_at", hi).limit(10);
      const event = (events ?? []).find((e) => e.title && (e.title.toLowerCase().includes(title.toLowerCase()) || title.toLowerCase().includes(e.title.toLowerCase()))) ?? (events?.length === 1 ? events[0] : null);
      const businessId = event?.business_id ?? acct.business_id;

      if (seen) {
        await db.from("meeting_notes").update({ body_text: body, modified_at: f.modifiedTime }).eq("id", seen.id);
        continue;
      }

      // A "meeting" conversation, so extraction turns next steps into tasks with the meeting as source.
      const { data: thread, error: tErr } = await db
        .from("threads")
        .upsert(
          { source: "meeting", account_id: accountId, external_id: f.id, subject: `Meeting: ${title}`, business_id: businessId, last_message_at: meetingAt, participants: [] },
          { onConflict: "source,account_id,external_id" },
        )
        .select("id")
        .single();
      if (tErr) throw new Error(`meeting thread: ${tErr.message}`);
      const { data: msg, error: mErr } = await db
        .from("messages")
        .upsert(
          { thread_id: thread.id, external_id: f.id, direction: "inbound", from_name: "Notes by Gemini", from_email: null, sent_at: meetingAt, snippet: body.slice(0, 200), body_text: body, extraction_status: body.length > 80 ? "pending" : "skipped" },
          { onConflict: "thread_id,external_id" },
        )
        .select("id")
        .single();
      if (mErr) throw new Error(`meeting message: ${mErr.message}`);
      await db.from("meeting_notes").insert({
        account_id: accountId,
        drive_file_id: f.id,
        title,
        meeting_at: meetingAt,
        doc_url: f.webViewLink,
        calendar_event_id: event?.id ?? null,
        thread_id: thread.id,
        business_id: businessId,
        body_text: body,
        modified_at: f.modifiedTime,
      });
      await indexItem({ source: "messages", sourceId: msg.id, businessId, occurredAt: meetingAt, text: `Meeting notes: ${title}\n${body}` });
      added++;
    }
    pageToken = res.data.nextPageToken ?? undefined;
  } while (pageToken);

  await setState(cursorKey, { modifiedAfter: started });
  return added;
}

export async function runMeetingNotes(): Promise<Record<string, number | string>> {
  const { data: accounts } = await adminClient().from("connected_accounts").select("id, external_account_id").eq("provider", "google").eq("status", "active");
  const out: Record<string, number | string> = {};
  for (const a of accounts ?? []) {
    try {
      out[a.external_account_id] = await syncMeetingNotes(a.id);
    } catch (e) {
      out[a.external_account_id] = isAuthRevoked(e) ? "needs reconnect" : `error: ${String(e).slice(0, 200)}`;
    }
  }
  return out;
}
