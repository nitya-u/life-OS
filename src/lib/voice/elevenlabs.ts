import "server-only";

const API = "https://api.elevenlabs.io/v1";
export const voiceConfigured = () => !!(process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_AGENT_ID);

async function el<T>(path: string, init: RequestInit = {}): Promise<T> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error("Voice isn't set up yet (ELEVENLABS_API_KEY missing)");
  const res = await fetch(`${API}${path}`, { ...init, headers: { "xi-api-key": key, "Content-Type": "application/json", ...(init.headers ?? {}) } });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${JSON.stringify(json).slice(0, 200)}`);
  return json as T;
}

/** Short-lived URL the Haven app uses to open a live voice session with Martha (tap-to-talk). */
export async function signedSessionUrl(): Promise<string> {
  const agent = process.env.ELEVENLABS_AGENT_ID!;
  const r = await el<{ signed_url: string }>(`/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(agent)}`);
  return r.signed_url;
}

/**
 * Martha rings Nitya's phone (Twilio number imported into ElevenLabs). Used for the
 * morning brief call or when she asks "call me in 10 minutes".
 */
export async function callNitya(firstMessage?: string): Promise<{ callSid?: string }> {
  const to = process.env.NITYA_PHONE;
  if (!to) throw new Error("Calling isn't set up yet (NITYA_PHONE missing)");
  return callNumber(to, firstMessage);
}

/** Martha rings any number (E.164) from Haven's Twilio number. */
export async function callNumber(to: string, firstMessage?: string): Promise<{ callSid?: string }> {
  const phoneId = process.env.ELEVENLABS_PHONE_NUMBER_ID;
  if (!phoneId) throw new Error("Calling isn't set up yet (ELEVENLABS_PHONE_NUMBER_ID missing)");
  return el<{ callSid?: string }>("/convai/twilio/outbound-call", {
    method: "POST",
    body: JSON.stringify({
      agent_id: process.env.ELEVENLABS_AGENT_ID,
      agent_phone_number_id: phoneId,
      to_number: to,
      ...(firstMessage ? { conversation_initiation_client_data: { conversation_config_override: { agent: { first_message: firstMessage } } } } : {}),
    }),
  });
}
