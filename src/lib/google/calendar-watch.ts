import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { google } from "googleapis";
import { adminClient } from "../supabase/admin";
import { env } from "../env";
import { clientForAccount } from "./oauth";

// Google ends Calendar channels after about a week; ask for that and renew with two days to spare.
const TTL_S = 7 * 86_400;
const RENEW_BEFORE_MS = 2 * 86_400_000;

/**
 * Makes sure every included calendar of one Google account pushes changes to /api/webhooks/calendar.
 * Cheap when nothing is due: one query, no Google calls. Runs from every sync, so a newly
 * connected account or a newly included calendar gets push within 15 minutes.
 */
export async function ensureCalendarWatches(accountId: string) {
  const base = env.appBaseUrl();
  if (!base.startsWith("https://")) return { skipped: "push needs an https APP_BASE_URL" };
  const db = adminClient();
  const due = new Date(Date.now() + RENEW_BEFORE_MS).toISOString();
  const { data: calendars, error } = await db
    .from("calendars")
    .select("id, external_calendar_id, watch_channel_id, watch_resource_id")
    .eq("account_id", accountId)
    .eq("included", true)
    .or(`watch_expires_at.is.null,watch_expires_at.lt.${due}`);
  if (error) throw error;
  if (!calendars?.length) return { renewed: 0 };

  const cal = google.calendar({ version: "v3", auth: await clientForAccount(accountId) });
  let renewed = 0;
  const failed: string[] = [];
  for (const c of calendars) {
    try {
      const id = randomUUID();
      const token = randomBytes(24).toString("base64url");
      const { data } = await cal.events.watch({
        calendarId: c.external_calendar_id,
        requestBody: { id, type: "web_hook", address: `${base}/api/webhooks/calendar`, token, params: { ttl: String(TTL_S) } },
      });
      await db
        .from("calendars")
        .update({
          watch_channel_id: id,
          watch_resource_id: data.resourceId ?? null,
          watch_token: token,
          watch_expires_at: data.expiration ? new Date(Number(data.expiration)).toISOString() : new Date(Date.now() + TTL_S * 1000).toISOString(),
        })
        .eq("id", c.id);
      renewed++;
      // The old channel would keep firing until it lapses; stop it so each change arrives once.
      if (c.watch_channel_id && c.watch_resource_id) {
        await cal.channels.stop({ requestBody: { id: c.watch_channel_id, resourceId: c.watch_resource_id } }).catch(() => undefined);
      }
    } catch (err) {
      // Some calendars (e.g. holidays, read-only shares) refuse watches; the 15-minute sync still covers them.
      failed.push(`${c.external_calendar_id}: ${String((err as Error).message ?? err).slice(0, 120)}`);
    }
  }
  return failed.length ? { renewed, failed } : { renewed };
}
