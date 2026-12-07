import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { adminClient } from "../supabase/admin";

/**
 * Paired iPhones (the Haven iOS app and its widgets). Each gets one long random token,
 * shown once at pairing, kept in the phone's Keychain, and stored here only as a hash.
 * Revoking a device in Settings cuts off its widgets and its app sign-in at once.
 */

const hash = (t: string) => createHash("sha256").update(t).digest("base64url");

export type WidgetDevice = { id: string; name: string; created_at: string; last_seen_at: string | null };

export async function pairDevice(name: string) {
  const token = `hv_${randomBytes(32).toString("base64url")}`;
  const { data, error } = await adminClient()
    .from("widget_devices")
    .insert({ name: name.trim().slice(0, 60) || "iPhone", token_hash: hash(token) })
    .select("id, name")
    .single();
  if (error) throw new Error(error.message);
  return { ...data, token };
}

export async function listDevices(): Promise<WidgetDevice[]> {
  const { data } = await adminClient().from("widget_devices").select("id, name, created_at, last_seen_at").is("revoked_at", null).order("created_at");
  return data ?? [];
}

export async function revokeDevice(id: string) {
  await adminClient().from("widget_devices").update({ revoked_at: new Date().toISOString() }).eq("id", id);
}

/** Checks `Authorization: Bearer hv_…`. Returns the device id, or null. */
export async function verifyDevice(header: string | null): Promise<string | null> {
  const m = header?.match(/^Bearer\s+(hv_[A-Za-z0-9_-]{20,})$/i);
  if (!m) return null;
  const db = adminClient();
  const { data } = await db.from("widget_devices").select("id, last_seen_at").eq("token_hash", hash(m[1])).is("revoked_at", null).maybeSingle();
  if (!data) return null;
  // Touch last_seen at most every 10 minutes, so widget refreshes don't write on every call.
  if (!data.last_seen_at || Date.now() - new Date(data.last_seen_at).getTime() > 600_000) {
    await db.from("widget_devices").update({ last_seen_at: new Date().toISOString() }).eq("id", data.id);
  }
  return data.id;
}
