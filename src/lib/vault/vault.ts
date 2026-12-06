import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { adminClient } from "../supabase/admin";
import { env } from "../env";

/**
 * Personal documents vault (Nitya's rule, 6 Dec 2026): government documents and numbers such as
 * passport and bank account numbers may be kept for quick access, encrypted with their own key
 * (VAULT_ENCRYPTION_KEY, separate from the OAuth token key). Never passwords, PINs, CVVs or OTPs.
 */
export const VAULT_KINDS = ["passport", "pan", "aadhaar", "driving_licence", "voter_id", "bank_account", "insurance", "vehicle", "property", "tax", "other"] as const;
export type VaultKind = (typeof VAULT_KINDS)[number];

const FORBIDDEN = /\b(password|passcode|pwd|pin|cvv|cvc|otp|one[- ]time|upi pin|mpin|net ?banking login)\b/i;

export class VaultNotConfigured extends Error {
  constructor() {
    super("The vault isn't set up yet (VAULT_ENCRYPTION_KEY missing)");
  }
}

function key(): Buffer {
  const k = env.vaultEncryptionKey();
  if (!k) throw new VaultNotConfigured();
  const buf = Buffer.from(k, "base64");
  if (buf.length !== 32) throw new Error("VAULT_ENCRYPTION_KEY must be 32 bytes, base64-encoded");
  return buf;
}

export function sealVault(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["vv1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}

export function openVault(sealed: string): string {
  const [v, iv, tag, ct] = sealed.split(".");
  if (v !== "vv1") throw new Error("Unrecognised vault format");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
}

/** Refuses anything that looks like a password, PIN, CVV or one-time code. */
export function assertAllowed(...texts: (string | null | undefined)[]) {
  for (const t of texts) if (t && FORBIDDEN.test(t)) throw new Error("Passwords, PINs, CVVs and one-time codes never go in the vault. Keep those in your password manager.");
}

export type Via = "app" | "chat" | "mcp" | "voice";

export async function saveVaultItem(input: {
  kind: VaultKind;
  title: string;
  holder?: string | null;
  number?: string | null;
  details?: string | null;
  issued_on?: string | null;
  expires_on?: string | null;
  file_path?: string | null;
}, via: Via) {
  assertAllowed(input.title, input.details);
  const number = input.number?.replace(/\s+/g, " ").trim() || null;
  const row = {
    kind: input.kind,
    title: input.title,
    holder: input.holder ?? null,
    number_enc: number ? sealVault(number) : null,
    number_hint: number ? number.replace(/[\s-]/g, "").slice(-4) : null,
    details_enc: input.details ? sealVault(input.details) : null,
    issued_on: input.issued_on ?? null,
    expires_on: input.expires_on ?? null,
    file_path: input.file_path ?? null,
  };
  const db = adminClient();
  const { data, error } = await db.from("vault_items").insert(row).select("id, title, number_hint, expires_on").single();
  if (error) throw new Error(`vault: ${error.message}`);
  await db.from("vault_access_log").insert({ item_id: data.id, action: "create", via });
  // Expiring documents get a renewal reminder in life admin (no numbers there).
  if (row.expires_on) {
    await db.from("life_admin").insert({ title: `${input.title} renewal`, category: "identity", kept_in: "Haven vault", renews_on: row.expires_on, remind_days_before: 90 });
  }
  return data;
}

/** Lists items without numbers (safe anywhere). */
export async function listVault(query?: string) {
  let q = adminClient().from("vault_items").select("id, kind, title, holder, number_hint, issued_on, expires_on, file_path").order("title");
  if (query) q = q.or(`title.ilike.%${query.replace(/[%,()]/g, "")}%,kind.ilike.%${query.replace(/[%,()]/g, "")}%,holder.ilike.%${query.replace(/[%,()]/g, "")}%`);
  const { data } = await q;
  return data ?? [];
}

/** Decrypts one item's number/details. Only in Haven itself (app or chat), never over the Claude connector or a call. */
export async function revealVaultItem(id: string, via: Via) {
  if (via === "mcp" || via === "voice") throw new Error("Vault numbers are only shown inside Haven. Open the vault in the app.");
  const db = adminClient();
  const { data, error } = await db.from("vault_items").select("*").eq("id", id).single();
  if (error || !data) throw new Error("Not found");
  await db.from("vault_access_log").insert({ item_id: id, action: "reveal", via });
  return {
    id: data.id,
    kind: data.kind,
    title: data.title,
    holder: data.holder,
    number: data.number_enc ? openVault(data.number_enc) : null,
    details: data.details_enc ? openVault(data.details_enc) : null,
    issued_on: data.issued_on,
    expires_on: data.expires_on,
    file_path: data.file_path,
  };
}

export async function deleteVaultItem(id: string, via: Via) {
  const db = adminClient();
  const { data } = await db.from("vault_items").select("file_path").eq("id", id).single();
  if (data?.file_path) await db.storage.from("vault").remove([data.file_path]);
  await db.from("vault_items").delete().eq("id", id);
  await db.from("vault_access_log").insert({ item_id: null, action: "delete", via });
}
