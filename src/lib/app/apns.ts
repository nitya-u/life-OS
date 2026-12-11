import "server-only";
import { connect } from "node:http2";
import { createPrivateKey, sign } from "node:crypto";
import { adminClient } from "../supabase/admin";
import { env } from "../env";

/**
 * Apple Push Notifications for the native Haven app. Needs three Vercel env vars, from
 * developer.apple.com → Keys (one "Apple Push Notifications service" key works for every app):
 * APNS_KEY (the .p8 file's text), APNS_KEY_ID, APNS_TEAM_ID. Without them this does nothing.
 */
function config() {
  const key = env.optional("APNS_KEY");
  const keyId = env.optional("APNS_KEY_ID");
  const teamId = env.optional("APNS_TEAM_ID");
  if (!key || !keyId || !teamId) return null;
  return { key: key.replace(/\\n/g, "\n"), keyId, teamId, topic: env.optional("APNS_TOPIC") ?? "com.nityaumat.haven" };
}

export const apnsConfigured = () => config() !== null;

let cached: { jwt: string; at: number } | null = null;
/** Apple wants a fresh token at most once every 20 minutes and rejects ones older than an hour. */
function jwt(c: NonNullable<ReturnType<typeof config>>) {
  if (cached && Date.now() - cached.at < 40 * 60_000) return cached.jwt;
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const iat = Math.floor(Date.now() / 1000);
  const data = `${b64({ alg: "ES256", kid: c.keyId })}.${b64({ iss: c.teamId, iat })}`;
  const sig = sign("sha256", Buffer.from(data), { key: createPrivateKey(c.key), dsaEncoding: "ieee-p1363" }).toString("base64url");
  cached = { jwt: `${data}.${sig}`, at: Date.now() };
  return cached.jwt;
}

type Msg = { title: string; body: string; url?: string; tag?: string; actions?: { action: string; title: string }[] };

function post(host: string, token: string, payload: string, headers: Record<string, string>): Promise<{ status: number; reason?: string }> {
  return new Promise((resolve) => {
    const client = connect(`https://${host}`);
    client.on("error", (e) => resolve({ status: 0, reason: String(e.message ?? e) }));
    const req = client.request({ ":method": "POST", ":path": `/3/device/${token}`, "content-type": "application/json", ...headers });
    let status = 0;
    let body = "";
    req.on("response", (h) => (status = Number(h[":status"] ?? 0)));
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      client.close();
      let reason: string | undefined;
      try {
        reason = body ? (JSON.parse(body) as { reason?: string }).reason : undefined;
      } catch {}
      resolve({ status, reason });
    });
    req.on("error", (e) => {
      client.close();
      resolve({ status: 0, reason: String(e.message ?? e) });
    });
    req.setTimeout(10_000, () => req.close());
    req.end(payload);
  });
}

/** Sends to every paired iPhone that allowed notifications. Forgets tokens Apple says are dead. */
export async function sendApns(msg: Msg): Promise<{ sent: number; failed: number; error?: string }> {
  const c = config();
  if (!c) return { sent: 0, failed: 0 };
  const db = adminClient();
  const { data: devices } = await db.from("widget_devices").select("id, apns_token, apns_sandbox").is("revoked_at", null).not("apns_token", "is", null);
  if (!devices?.length) return { sent: 0, failed: 0 };
  const payload = JSON.stringify({
    // A category gives the notification its buttons in the app (water: "Drank a glass" / "500 ml").
    aps: { alert: { title: msg.title, body: msg.body }, sound: "default", "thread-id": msg.tag ?? "martha", ...(msg.actions?.length && msg.tag ? { category: msg.tag } : {}) },
    url: msg.url ?? "/",
  });
  let sent = 0;
  let failed = 0;
  let error: string | undefined;
  await Promise.all(
    devices.map(async (d) => {
      const host = d.apns_sandbox ? "api.sandbox.push.apple.com" : "api.push.apple.com";
      const headers: Record<string, string> = { authorization: `bearer ${jwt(c)}`, "apns-topic": c.topic, "apns-push-type": "alert", "apns-priority": "10" };
      if (msg.tag) headers["apns-collapse-id"] = msg.tag.slice(0, 64);
      const r = await post(host, d.apns_token!, payload, headers);
      if (r.status === 200) return void sent++;
      failed++;
      error = `${r.status} ${r.reason ?? ""}`.trim();
      console.error("apns failed", d.id, error);
      if (r.status === 410 || r.reason === "BadDeviceToken" || r.reason === "Unregistered") await db.from("widget_devices").update({ apns_token: null }).eq("id", d.id);
    }),
  );
  return { sent, failed, error };
}
