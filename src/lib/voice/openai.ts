import "server-only";
import { MARTHA, contextLine } from "../brain/martha";
import { env } from "../env";

/**
 * Martha on OpenAI's Realtime API (speech to speech). OpenAI listens, thinks and speaks in
 * one model, so replies start in well under a second and he can talk over her. Her tools
 * are Haven's own, reached through the MCP endpoint /api/voice/mcp, so nothing on the call
 * needs a long-running server here.
 *
 * In the app only: WebRTC through /api/voice/openai/session (the browser never holds a key).
 * Phone calling (Twilio, ElevenLabs) was removed on 9 Dec at Nitya's request.
 */

const API = "https://api.openai.com/v1";
export const realtimeConfigured = () => !!process.env.OPENAI_API_KEY && !!process.env.VOICE_LLM_SECRET;
const model = () => process.env.OPENAI_REALTIME_MODEL || "gpt-realtime-2.1";
const voice = () => process.env.OPENAI_REALTIME_VOICE || "marin";

const ON_CALL = `

You are talking out loud, live. Sound like a real person on the phone: short, natural sentences, contractions, the odd "mm" or "right". One to three sentences at a time, then let him talk. No lists, markdown, links, emoji or ids. Say times like "four thirty". He can interrupt you; if he does, stop and listen.
Before a lookup or action, say a few words first ("One sec, checking your calendar") so there's never dead air. Use Haven's tools for anything about his mail, calendar, tasks, people, Notion, health or money; never guess.
When he directly asks you to do something (send, add or cancel an event), just do it and confirm in a few words. Only read back and wait for his yes when it's your own idea or the details are unclear. Before a time-sensitive message, check the time; if the moment has passed, tell him instead. Never read out document numbers; offer to show them in the app.`;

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

/** Session settings for an in-app call. */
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
