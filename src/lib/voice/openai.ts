import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { MARTHA, contextLine } from "../brain/martha";
import { env } from "../env";
import { safeEqual } from "../connectors/store";

/**
 * Martha on OpenAI's Realtime API (speech to speech). OpenAI listens, thinks and speaks in
 * one model, so replies start in well under a second and he can talk over her. Her tools
 * are Haven's own, reached through the MCP endpoint /api/voice/mcp, so nothing on the call
 * needs a long-running server here.
 *
 * In the app: WebRTC through /api/voice/openai/session (the browser never holds a key).
 * On the phone: Twilio rings Nitya and bridges the call to OpenAI's SIP endpoint; OpenAI
 * then asks /api/voice/openai/webhook whether to take it.
 */

const API = "https://api.openai.com/v1";
export const realtimeConfigured = () => !!process.env.OPENAI_API_KEY && !!process.env.VOICE_LLM_SECRET;
const model = () => process.env.OPENAI_REALTIME_MODEL || "gpt-realtime-2.1";
const voice = () => process.env.OPENAI_REALTIME_VOICE || "marin";

const ON_CALL = `

You are talking out loud, live. Sound like a real person on the phone: short, natural sentences, contractions, the odd "mm" or "right". One to three sentences at a time, then let him talk. No lists, markdown, links, emoji or ids. Say times like "four thirty". He can interrupt you; if he does, stop and listen.
Before a lookup or action, say a few words first ("One sec, checking your calendar") so there's never dead air. Use Haven's tools for anything about his mail, calendar, tasks, people, Notion, health or money; never guess.
When he directly asks you to do something (send, call, add or cancel an event), just do it and confirm in a few words. Only read back and wait for his yes when it's your own idea or the details are unclear. Before a time-sensitive call or message, check the time; if the moment has passed, tell him instead. Never read out document numbers; offer to show them in the app.`;

/**
 * Haven's tools as a Realtime MCP tool. Realtime accepts fewer fields than the Responses
 * API (e.g. no server_description: that 400'd every call on 8 Dec), so keep it to these.
 */
export function havenMcpTool() {
  return {
    type: "mcp" as const,
    server_label: "haven",
    server_url: `${env.appBaseUrl()}/api/voice/mcp`,
    headers: { Authorization: `Bearer ${process.env.VOICE_LLM_SECRET}` },
    require_approval: "never" as const,
  };
}

/** Session settings shared by app and phone calls. */
export async function sessionConfig(opts: { greeting?: string } = {}) {
  const instructions = `${MARTHA}${ON_CALL}\n\n${await contextLine()}${opts.greeting ? `\n\nOpen the call by saying, in your own words: ${opts.greeting}` : "\n\nOpen the call with a short, warm hello (one line) and let him speak."}`;
  return {
    type: "realtime" as const,
    model: model(),
    instructions,
    audio: {
      input: { turn_detection: { type: "semantic_vad", eagerness: "auto", interrupt_response: true, create_response: true }, noise_reduction: { type: "near_field" } },
      output: { voice: voice() },
    },
    tools: [havenMcpTool()],
  };
}

async function openai(path: string, init: RequestInit): Promise<Response> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error("OpenAI voice isn't set up yet (OPENAI_API_KEY missing)");
  return fetch(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${key}`, ...(init.headers ?? {}) } });
}

/** In-app call: forwards the browser's SDP offer with Martha's session; returns OpenAI's SDP answer. */
export async function startWebrtc(offerSdp: string): Promise<string> {
  const form = new FormData();
  form.set("sdp", offerSdp);
  form.set("session", JSON.stringify(await sessionConfig()));
  const res = await openai("/realtime/calls", { method: "POST", body: form });
  const text = await res.text();
  if (!res.ok) throw new Error(`OpenAI ${res.status}: ${text.slice(0, 200)}`);
  return text;
}

export async function acceptCall(callId: string, greeting?: string) {
  const res = await openai(`/realtime/calls/${encodeURIComponent(callId)}/accept`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(await sessionConfig({ greeting })),
  });
  if (!res.ok) throw new Error(`OpenAI accept ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

export async function rejectCall(callId: string) {
  await openai(`/realtime/calls/${encodeURIComponent(callId)}/reject`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status_code: 603 }) }).catch(() => undefined);
}

/**
 * OpenAI signs webhooks the Standard Webhooks way: base64 HMAC-SHA256 of "id.timestamp.body"
 * with the secret after "whsec_" (base64), in a header like "v1,<sig> v1,<sig2>".
 */
export function verifyOpenaiWebhook(body: string, headers: Headers, secret: string | undefined, now = Date.now()): boolean {
  const id = headers.get("webhook-id");
  const ts = headers.get("webhook-timestamp");
  const sigs = headers.get("webhook-signature");
  if (!secret || !id || !ts || !sigs) return false;
  if (Math.abs(now / 1000 - Number(ts)) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const want = Buffer.from(createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest("base64"));
  return sigs.split(" ").some((s) => {
    const got = Buffer.from(s.replace(/^v1,/, ""));
    return got.length === want.length && timingSafeEqual(got, want);
  });
}

/**
 * Proof that a SIP call reaching OpenAI's number for this project was placed by Haven
 * (Twilio passes it on as an X- header). Expires after 10 minutes. The greeting rides along.
 */
export function callTicket(greeting = "", now = Date.now()): string {
  const g = Buffer.from(greeting.slice(0, 300)).toString("base64url");
  const body = `${now}.${g}`;
  return `${body}.${createHmac("sha256", process.env.VOICE_LLM_SECRET ?? "").update(body).digest("base64url")}`;
}

export function readTicket(ticket: string | null | undefined, now = Date.now()): { greeting: string } | null {
  const [ts, g, sig] = (ticket ?? "").split(".");
  if (!ts || g === undefined || !sig || !process.env.VOICE_LLM_SECRET) return null;
  if (now - Number(ts) > 10 * 60_000 || Number(ts) > now + 60_000) return null;
  if (!safeEqual(sig, createHmac("sha256", process.env.VOICE_LLM_SECRET).update(`${ts}.${g}`).digest("base64url"))) return null;
  return { greeting: Buffer.from(g, "base64url").toString() };
}

/** Rings Nitya from Haven's Twilio number; when he picks up, Twilio bridges the call to Martha on OpenAI. */
export async function ringViaOpenai(to: string, greeting?: string): Promise<{ callSid?: string }> {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  const project = process.env.OPENAI_PROJECT_ID;
  if (!sid || !token || !from || !project) throw new Error("OpenAI calls need TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER and OPENAI_PROJECT_ID");
  const sip = `sip:${project}@sip.api.openai.com;transport=tls?X-Haven-Ticket=${encodeURIComponent(callTicket(greeting))}`;
  const twiml = `<Response><Dial answerOnBridge="true"><Sip>${sip.replace(/&/g, "&amp;")}</Sip></Dial></Response>`;
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Calls.json`, {
    method: "POST",
    headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ To: to, From: from, Twiml: twiml }),
  });
  const json = (await res.json().catch(() => ({}))) as { sid?: string; message?: string };
  if (!res.ok) throw new Error(`Twilio ${res.status}: ${json.message ?? "call failed"}`);
  return { callSid: json.sid };
}

export const openaiVoiceDefault = () => process.env.VOICE_PROVIDER === "openai";
