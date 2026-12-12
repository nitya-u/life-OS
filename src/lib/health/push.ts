import "server-only";
import { generateVAPIDKeys, sendNotification, WebPushError } from "web-push";
import { adminClient } from "../supabase/admin";
import { decryptSecret, encryptSecret } from "../crypto";
import { getState } from "../connectors/store";
import { env } from "../env";
import { sendApns } from "../app/apns";

type Vapid = { publicKey: string; privateKeyEnc: string };

/**
 * VAPID keys for Web Push. Made once on first use and kept in connector_state
 * (private key encrypted with TOKEN_ENCRYPTION_KEY), so nothing needs adding in Vercel.
 */
async function vapid(): Promise<{ publicKey: string; privateKey: string }> {
  const saved = await getState<Vapid>("push.vapid");
  if (saved?.publicKey && saved.privateKeyEnc) return { publicKey: saved.publicKey, privateKey: decryptSecret(saved.privateKeyEnc) };
  const k = generateVAPIDKeys();
  // Insert only if absent: if another request raced us, its keys win and ours are dropped.
  await adminClient()
    .from("connector_state")
    .upsert({ key: "push.vapid", value: { publicKey: k.publicKey, privateKeyEnc: encryptSecret(k.privateKey) } satisfies Vapid, updated_at: new Date().toISOString() }, { onConflict: "key", ignoreDuplicates: true });
  const again = await getState<Vapid>("push.vapid");
  return { publicKey: again!.publicKey, privateKey: decryptSecret(again!.privateKeyEnc) };
}

export const vapidPublicKey = async () => (await vapid()).publicKey;

export type PushMessage = { title: string; body: string; url?: string; tag?: string; actions?: { action: string; title: string }[]; category?: string; data?: Record<string, string>; urgent?: boolean };

/**
 * The Topic header lets a newer push replace an undelivered older one. Apple's service rejects
 * our plain-word tags with 400 BadWebPushTopic (9 Dec: every push to the iPhone failed that way),
 * so Apple devices get no topic; the notification's own tag still replaces the old one on screen.
 */
export function topicFor(endpoint: string, tag?: string): string | undefined {
  if (!tag || /(^|\.)push\.apple\.com$/i.test(new URL(endpoint).hostname)) return undefined;
  const t = tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
  return t || undefined;
}

/** Sends to every subscribed device. Drops subscriptions the push service says are gone. */
export async function sendPush(msg: PushMessage): Promise<{ sent: number; failed: number; error?: string }> {
  // The native app gets the same notification through Apple's push service.
  const [web, app] = await Promise.all([sendWebPush(msg), sendApns(msg).catch((e) => ({ sent: 0, failed: 1, error: String((e as Error).message ?? e) }))]);
  return { sent: web.sent + app.sent, failed: web.failed + app.failed, error: web.sent + app.sent > 0 ? undefined : (web.error ?? app.error) };
}

async function sendWebPush(msg: PushMessage): Promise<{ sent: number; failed: number; error?: string }> {
  const db = adminClient();
  const { data: subs } = await db.from("push_subscriptions").select("id, endpoint, keys, failures");
  if (!subs?.length) return { sent: 0, failed: 0 };
  const { publicKey, privateKey } = await vapid();
  const vapidDetails = { subject: env.appBaseUrl().startsWith("https://") ? env.appBaseUrl() : "https://www.nityaumat.com", publicKey, privateKey };
  let sent = 0;
  let failed = 0;
  let lastError: string | undefined;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await sendNotification({ endpoint: s.endpoint, keys: s.keys as { p256dh: string; auth: string } }, JSON.stringify(msg), { vapidDetails, TTL: 60 * 60, urgency: "normal", topic: topicFor(s.endpoint, msg.tag) });
        sent++;
        await db.from("push_subscriptions").update({ last_ok_at: new Date().toISOString(), failures: 0 }).eq("id", s.id);
      } catch (e) {
        failed++;
        const code = e instanceof WebPushError ? e.statusCode : 0;
        if (code === 404 || code === 410 || (s.failures ?? 0) >= 9) await db.from("push_subscriptions").delete().eq("id", s.id);
        else await db.from("push_subscriptions").update({ failures: (s.failures ?? 0) + 1 }).eq("id", s.id);
        // The push service says why in the body (Apple: {"reason":"VapidPkHashMismatch"} and the like).
        const why = e instanceof WebPushError ? String(e.body ?? "").slice(0, 200) : "";
        lastError = why || String((e as Error).message ?? e).slice(0, 200);
        console.error("push failed", code, new URL(s.endpoint).host, lastError);
      }
    }),
  );
  return { sent, failed, error: lastError };
}
