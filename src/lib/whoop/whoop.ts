import "server-only";
import { adminClient } from "../supabase/admin";
import { env } from "../env";
import { decryptSecret, encryptSecret } from "../crypto";
import { fetchWithRetry, getState, setState, signConnectorState, upsertAccount } from "../connectors/store";
import { whoopDay } from "./mapping";

const AUTH = "https://api.prod.whoop.com/oauth/oauth2/auth";
const TOKEN = "https://api.prod.whoop.com/oauth/oauth2/token";
const API = "https://api.prod.whoop.com/developer";
export const WHOOP_SCOPES = ["offline", "read:recovery", "read:cycles", "read:sleep", "read:workout", "read:body_measurement", "read:profile"];

export const whoopRedirectUri = () => `${env.appBaseUrl()}/api/whoop/callback`;
export const whoopConfigured = () => !!(process.env.WHOOP_CLIENT_ID && process.env.WHOOP_CLIENT_SECRET);

export function whoopConsentUrl() {
  const u = new URL(AUTH);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", env.whoopClientId());
  u.searchParams.set("redirect_uri", whoopRedirectUri());
  u.searchParams.set("scope", WHOOP_SCOPES.join(" "));
  u.searchParams.set("state", signConnectorState("whoop", env.tokenEncryptionKey()));
  return u.toString();
}

type TokenRes = { access_token: string; refresh_token: string; expires_in: number; scope: string };

async function tokenRequest(params: Record<string, string>): Promise<TokenRes> {
  const res = await fetch(TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.whoopClientId(), client_secret: env.whoopClientSecret(), ...params }),
  });
  if (!res.ok) throw new Error(`Whoop token ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

async function saveTokens(accountId: string, t: TokenRes) {
  const { error } = await adminClient().from("account_tokens").upsert({
    account_id: accountId,
    refresh_token_enc: encryptSecret(t.refresh_token),
    access_token_enc: encryptSecret(t.access_token),
    access_token_expires_at: new Date(Date.now() + (t.expires_in - 60) * 1000).toISOString(),
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(`whoop tokens: ${error.message}`);
}

export async function completeWhoop(code: string): Promise<string> {
  const t = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: whoopRedirectUri() });
  const profile = (await (await fetch(`${API}/v2/user/profile/basic`, { headers: { Authorization: `Bearer ${t.access_token}` } })).json()) as { user_id: number; email: string; first_name: string };
  const { data: personal } = await adminClient().from("businesses").select("id").eq("slug", "personal").maybeSingle();
  const id = await upsertAccount({ provider: "whoop", external_account_id: String(profile.user_id), display_name: `Whoop (${profile.first_name ?? profile.email})`, business_id: personal?.id ?? null, scopes: t.scope.split(" ") });
  await saveTokens(id, t);
  return id;
}

async function whoopAccount() {
  const { data } = await adminClient().from("connected_accounts").select("id").eq("provider", "whoop").eq("status", "active").limit(1).maybeSingle();
  return data?.id ?? null;
}

/** Access token, refreshed when needed. Whoop rotates refresh tokens, so the new pair is saved at once. */
async function accessToken(accountId: string): Promise<string> {
  const db = adminClient();
  const { data } = await db.from("account_tokens").select("refresh_token_enc, access_token_enc, access_token_expires_at").eq("account_id", accountId).single();
  if (!data) throw new Error("Whoop isn't connected");
  if (data.access_token_enc && data.access_token_expires_at && new Date(data.access_token_expires_at).getTime() > Date.now()) return decryptSecret(data.access_token_enc);
  try {
    const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: decryptSecret(data.refresh_token_enc), scope: "offline" });
    await saveTokens(accountId, t);
    return t.access_token;
  } catch (e) {
    await db.from("connected_accounts").update({ status: "needs_reauth", last_error: String(e).slice(0, 300) }).eq("id", accountId);
    throw e;
  }
}

async function collection<T>(token: string, path: string, startIso: string): Promise<T[]> {
  const out: T[] = [];
  let next: string | undefined;
  for (let i = 0; i < 20; i++) {
    const u = new URL(`${API}${path}`);
    u.searchParams.set("start", startIso);
    u.searchParams.set("limit", "25");
    if (next) u.searchParams.set("nextToken", next);
    const res = await fetchWithRetry(u.toString(), { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`Whoop ${path} ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const body = (await res.json()) as { records: T[]; next_token?: string | null };
    out.push(...body.records);
    next = body.next_token ?? undefined;
    if (!next) break;
  }
  return out;
}

type Cycle = { id: number; start: string; end: string | null; score_state: string; score?: { strain: number; kilojoule: number; average_heart_rate: number } };
type Recovery = { cycle_id: number; sleep_id: string; score_state: string; score?: { recovery_score: number; resting_heart_rate: number; hrv_rmssd_milli: number; spo2_percentage?: number } };
type Sleep = { id: string; cycle_id: number; start: string; end: string; nap: boolean; score_state: string; score?: { stage_summary: { total_in_bed_time_milli: number; total_awake_time_milli: number }; sleep_needed?: { baseline_milli: number; need_from_sleep_debt_milli: number; need_from_recent_strain_milli: number; need_from_recent_nap_milli: number }; respiratory_rate?: number; sleep_performance_percentage?: number } };
type Workout = { id: string; start: string; end: string; sport_name?: string; score_state: string; score?: { strain: number; average_heart_rate: number; kilojoule: number } };

/** Pulls the last N days of cycles, recovery, sleep and workouts into health_daily and workouts. */
export async function syncWhoop(days = 3, opts: { skipBriefCheck?: boolean } = {}): Promise<{ days: number; workouts: number; briefRewritten?: boolean } | { skipped: string }> {
  const accountId = await whoopAccount();
  if (!accountId) return { skipped: "not connected" };
  const token = await accessToken(accountId);
  const start = new Date(Date.now() - days * 86400_000).toISOString();
  const [cycles, recoveries, sleeps, workouts] = await Promise.all([
    collection<Cycle>(token, "/v2/cycle", start),
    collection<Recovery>(token, "/v2/recovery", start),
    collection<Sleep>(token, "/v2/activity/sleep", start),
    collection<Workout>(token, "/v2/activity/workout", start),
  ]);

  const byDay = new Map<string, Record<string, unknown>>();
  const dayOfCycle = new Map<number, string>();
  for (const c of cycles) {
    const day = whoopDay(c.start);
    dayOfCycle.set(c.id, day);
    const row = byDay.get(day) ?? { day };
    if (c.score) {
      row.day_strain = Math.round(c.score.strain * 10) / 10;
      // Whoop's kilojoules for the cycle = total energy burned that day (resting + active).
      if (c.score.kilojoule) row.kcal_burned = Math.round(c.score.kilojoule / 4.184);
    }
    byDay.set(day, row);
  }
  for (const r of recoveries) {
    const day = dayOfCycle.get(r.cycle_id);
    if (!day || !r.score) continue;
    Object.assign(byDay.get(day)!, {
      recovery_pct: Math.round(r.score.recovery_score),
      resting_hr: Math.round(r.score.resting_heart_rate),
      hrv_ms: Math.round(r.score.hrv_rmssd_milli * 10) / 10,
      spo2_pct: r.score.spo2_percentage ?? null,
    });
  }
  for (const s of sleeps.filter((x) => !x.nap)) {
    const day = dayOfCycle.get(s.cycle_id);
    if (!day || !s.score) continue;
    const st = s.score.stage_summary;
    const need = s.score.sleep_needed;
    Object.assign(byDay.get(day)!, {
      sleep_hours: Math.round(((st.total_in_bed_time_milli - st.total_awake_time_milli) / 3600_000) * 10) / 10,
      sleep_performance_pct: s.score.sleep_performance_percentage ?? null,
      respiratory_rate: s.score.respiratory_rate ?? null,
      sleep_need_hours: need ? Math.round(((need.baseline_milli + need.need_from_sleep_debt_milli + need.need_from_recent_strain_milli + need.need_from_recent_nap_milli) / 3600_000) * 10) / 10 : null,
    });
  }
  const db = adminClient();
  const rows = [...byDay.values()].map((r) => ({ ...r, source: "whoop", updated_at: new Date().toISOString() }));
  if (rows.length) {
    const { error } = await db.from("health_daily").upsert(rows, { onConflict: "day" });
    if (error) throw new Error(`health_daily: ${error.message}`);
  }
  const wRows = workouts.filter((w) => w.score).map((w) => ({
    external_id: `whoop:${w.id}`,
    started_at: w.start,
    ended_at: w.end,
    duration_min: Math.round((new Date(w.end).getTime() - new Date(w.start).getTime()) / 60_000),
    kind: w.sport_name ?? "workout",
    sport: w.sport_name ?? null,
    strain: Math.round(w.score!.strain * 10) / 10,
    avg_hr: Math.round(w.score!.average_heart_rate),
    calories: Math.round(w.score!.kilojoule / 4.184),
    source: "whoop",
  }));
  if (wRows.length) {
    const { error } = await db.from("workouts").upsert(wRows, { onConflict: "external_id" });
    if (error) throw new Error(`workouts: ${error.message}`);
  }
  await syncBodyWeight(token).catch((e) => console.error("whoop body", e));
  await db.from("connected_accounts").update({ last_synced_at: new Date().toISOString(), last_error: null }).eq("id", accountId);
  await setState("whoop.last", { at: Date.now() });
  let briefRewritten: boolean | undefined;
  if (!opts.skipBriefCheck) {
    // Keep Martha's brief in step with the ring when Whoop scores the night after the brief was written.
    const { refreshBriefIfHealthChanged } = await import("@/lib/life/triage");
    briefRewritten = await refreshBriefIfHealthChanged().catch((e) => (console.error("whoop: brief refresh", e), undefined));
  }
  return { days: rows.length, workouts: wRows.length, briefRewritten };
}

/** Weight from Whoop's body measurement, saved as today's reading when it changed. */
async function syncBodyWeight(token: string) {
  const res = await fetchWithRetry(`${API}/v2/user/measurement/body`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) return;
  const b = (await res.json()) as { height_meter?: number; weight_kilogram?: number };
  if (!b.weight_kilogram) return;
  const kg = Math.round(b.weight_kilogram * 10) / 10;
  const db = adminClient();
  const { data: last } = await db.from("body_metrics").select("weight_kg").not("weight_kg", "is", null).order("measured_on", { ascending: false }).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (last?.weight_kg === kg) return;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Calcutta" }).format(new Date());
  await db.from("body_metrics").delete().eq("measured_on", today).eq("source", "whoop");
  await db.from("body_metrics").insert({ measured_on: today, weight_kg: kg, source: "whoop", notes: "From the weight in Whoop" });
}

/** Every 5-minute run would be too chatty for Whoop's 10k/day limit: sync hourly, plus on webhooks. */
export async function runWhoop() {
  if (!whoopConfigured()) return { skipped: "not set up" };
  const last = await getState<{ at: number }>("whoop.last");
  if (last && Date.now() - last.at < 55 * 60_000) return { skipped: "synced recently" };
  return syncWhoop(3);
}
