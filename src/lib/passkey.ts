import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { adminClient } from "./supabase/admin";
import { env } from "./env";

/**
 * Face ID / passkey gate for the vault. Unlocking sets a signed, httpOnly cookie that lasts
 * five minutes; reveal and file routes check it. The owner's normal login is still required.
 */
const CHALLENGE = "haven_pk_challenge";
const UNLOCK = "haven_vault_unlock";
const UNLOCK_MS = 5 * 60_000;

function key() {
  const base = process.env.VAULT_ENCRYPTION_KEY || process.env.CRON_SECRET;
  if (!base) throw new Error("Vault isn't configured yet (VAULT_ENCRYPTION_KEY).");
  return createHmac("sha256", base).update("haven-passkey-v1").digest();
}
const sign = (v: string) => `${v}.${createHmac("sha256", key()).update(v).digest("base64url")}`;
function verifySigned(s: string | undefined): string | null {
  if (!s) return null;
  const i = s.lastIndexOf(".");
  if (i < 0) return null;
  const v = s.slice(0, i);
  const a = Buffer.from(sign(v));
  const b = Buffer.from(s);
  return a.length === b.length && timingSafeEqual(a, b) ? v : null;
}

function rp() {
  const u = new URL(env.appBaseUrl());
  return { rpID: u.hostname, origin: u.origin };
}

async function setChallenge(c: string) {
  (await cookies()).set(CHALLENGE, sign(`${c}|${Date.now() + 120_000}`), { httpOnly: true, secure: true, sameSite: "strict", path: "/api/passkey", maxAge: 120 });
}
async function takeChallenge(): Promise<string> {
  const jar = await cookies();
  const v = verifySigned(jar.get(CHALLENGE)?.value);
  jar.delete({ name: CHALLENGE, path: "/api/passkey" });
  const [c, exp] = (v ?? "").split("|");
  if (!c || Number(exp) < Date.now()) throw new Error("That took too long. Try again.");
  return c;
}

export async function hasPasskey() {
  const { count } = await adminClient().from("passkeys").select("id", { count: "exact", head: true });
  return (count ?? 0) > 0;
}

export async function registrationOptions() {
  const { rpID } = rp();
  const { data: existing } = await adminClient().from("passkeys").select("credential_id, transports");
  const opts = await generateRegistrationOptions({
    rpName: "Haven",
    rpID,
    userName: "nitya",
    userDisplayName: "Nitya",
    attestationType: "none",
    excludeCredentials: (existing ?? []).map((c) => ({ id: c.credential_id, transports: c.transports })),
    authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
  });
  await setChallenge(opts.challenge);
  return opts;
}

export async function finishRegistration(response: RegistrationResponseJSON, label?: string) {
  const { rpID, origin } = rp();
  const v = await verifyRegistrationResponse({ response, expectedChallenge: await takeChallenge(), expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true });
  if (!v.verified) throw new Error("Couldn't verify that passkey.");
  const c = v.registrationInfo.credential;
  await adminClient()
    .from("passkeys")
    .insert({ credential_id: c.id, public_key: Buffer.from(c.publicKey).toString("base64url"), counter: c.counter, transports: c.transports ?? [], label: label ?? null });
  await setUnlocked();
}

export async function authenticationOptions() {
  const { rpID } = rp();
  const { data } = await adminClient().from("passkeys").select("credential_id, transports");
  if (!data?.length) throw new Error("No passkey yet.");
  const opts = await generateAuthenticationOptions({ rpID, userVerification: "required", allowCredentials: data.map((c) => ({ id: c.credential_id, transports: c.transports })) });
  await setChallenge(opts.challenge);
  return opts;
}

export async function finishAuthentication(response: AuthenticationResponseJSON) {
  const { rpID, origin } = rp();
  const db = adminClient();
  const { data: row } = await db.from("passkeys").select("id, credential_id, public_key, counter, transports").eq("credential_id", response.id).maybeSingle();
  if (!row) throw new Error("Unknown passkey.");
  const v = await verifyAuthenticationResponse({
    response,
    expectedChallenge: await takeChallenge(),
    expectedOrigin: origin,
    expectedRPID: rpID,
    requireUserVerification: true,
    credential: { id: row.credential_id, publicKey: new Uint8Array(Buffer.from(row.public_key, "base64url")), counter: Number(row.counter), transports: row.transports },
  });
  if (!v.verified) throw new Error("Couldn't verify it's you.");
  await db.from("passkeys").update({ counter: v.authenticationInfo.newCounter, last_used_at: new Date().toISOString() }).eq("id", row.id);
  await setUnlocked();
}

async function setUnlocked() {
  (await cookies()).set(UNLOCK, sign(String(Date.now() + UNLOCK_MS)), { httpOnly: true, secure: true, sameSite: "strict", path: "/", maxAge: UNLOCK_MS / 1000 });
}

/** True when the vault was unlocked with a passkey in the last five minutes. */
export async function vaultUnlocked(): Promise<boolean> {
  const v = verifySigned((await cookies()).get(UNLOCK)?.value);
  return !!v && Number(v) > Date.now();
}

export async function lockVault() {
  (await cookies()).delete(UNLOCK);
}
