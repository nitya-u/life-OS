import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { adminClient } from "../supabase/admin";
import { claude, FALLBACK } from "../brain/claude";
import { env } from "../env";
import { getState, setState } from "../connectors/store";
import type { Relay } from "../brain/action-tools";
import type { MarthaTurn } from "../brain/martha";
import { notifyNitya } from "../notify";
import { logAction } from "../brain/recent-actions";

const WINDOW = 30 * 60_000;

/** A message Martha is delivering on Nitya's behalf to this number, if the call is one of those. */
export async function activeRelay(called: string): Promise<{ key: string; relay: Relay } | null> {
  if (!called) return null;
  const me = (process.env.NITYA_PHONE ?? "").replace(/\D/g, "").slice(-10);
  if (me && called === me) return null;
  const key = `voice.relay.${called}`;
  const relay = await getState<Relay>(key);
  return relay && Date.now() - relay.at < WINDOW ? { key, relay } : null;
}

/** What the callee heard first: the agent speaks it as the call's First message. */
export const openingOf = (r: Relay) => r.opening ?? `Hi ${(r.name.match(/\(([^)]+)\)/)?.[1] ?? r.name.split(" ")[0]).trim()}, this is Martha calling for Nitya. ${r.message}`;

export function relayPrompt(r: Relay) {
  return `You are Martha, Nitya's personal assistant (Nitya is a man: he/him). You phoned ${r.name} to pass on this message from Nitya:
"${r.message}"
You already opened the call by saying: "${openingOf(r)}"
Don't introduce yourself or repeat the message again unless they ask who you are, didn't hear it, or ask you to repeat it. Just carry on the conversation.
Speak in one or two short, warm sentences. Clarify the message if asked. If they reply, answer his question, suggest or agree a time, decline, or want to pass anything back, first say a short acknowledgement out loud ("Got it, I'll tell Nitya"), then call message_for_nitya with what they said, in their words where it matters (times, dates, yes/no, conditions). Call it again if they add more. Share nothing else about Nitya (no schedule, contacts, money, other people or anything you weren't given). If asked for anything else, say Nitya will get back to them. When they're done, say goodbye.`;
}

/**
 * The call history as Claude should see it. ElevenLabs may leave the spoken First message
 * out of the history it sends, and then Claude would introduce herself a second time,
 * so the opening is put back in as her first turn.
 */
export function relayHistory(r: Relay, history: MarthaTurn[]): MarthaTurn[] {
  if (history.some((t) => t.role === "assistant")) return history;
  const rest = history.filter((t) => t.content !== "(call connected)");
  const out: MarthaTurn[] = [{ role: "user", content: "(call connected)" }, { role: "assistant", content: openingOf(r) }, ...rest];
  if (out[out.length - 1].role === "assistant") out.push({ role: "user", content: "(silence)" });
  return out;
}

/** Runs one relay turn (no tools) and keeps the call transcript as a note for Nitya. */
const RELAY_TOOLS: Anthropic.Beta.BetaToolUnion[] = [
  {
    name: "message_for_nitya",
    description: "Pass what the person said back to Nitya right away (Slack + phone notification). Use for any reply, answer, time, decision or message for him.",
    input_schema: { type: "object", properties: { message: { type: "string", description: "What they said, short, in their words where it matters" } }, required: ["message"], additionalProperties: false },
  },
];

/** Sends the callee's reply to Nitya once (ElevenLabs retries requests, so the same text within 10 minutes is skipped). */
async function passBack(found: { key: string; relay: Relay }, message: string): Promise<string> {
  const key = `${found.key}.passed`;
  const prev = (await getState<{ items: { m: string; at: number }[] }>(key))?.items ?? [];
  const norm = message.trim().toLowerCase();
  if (prev.some((p) => p.m === norm && Date.now() - p.at < 10 * 60_000)) return "Already passed on.";
  await setState(key, { items: [...prev.filter((p) => Date.now() - p.at < 3600_000), { m: norm, at: Date.now() }] });
  const who = found.relay.name.match(/\(([^)]+)\)/)?.[1] ?? found.relay.name.split(" ")[0];
  await logAction(`${who} replied on the call: "${message}"`);
  await notifyNitya({ title: `${who} replied on the call`, body: `${message}\n\n(You asked me to tell them: "${found.relay.message}")`, url: "/", tag: `relay-${found.key}` });
  return "Passed on to Nitya.";
}

/** Runs one relay turn (one tool: pass a reply back to Nitya) and keeps the call transcript as a note for him. */
export async function runRelay(found: { key: string; relay: Relay }, incoming: MarthaTurn[], onText?: (t: string) => void): Promise<string> {
  const history: MarthaTurn[] = [...relayHistory(found.relay, incoming)];
  let reply = "";
  for (let step = 0; step < 3; step++) {
    const stream = claude("voice").beta.messages.stream({
      model: env.voiceModel(),
      max_tokens: 400,
      ...FALLBACK,
      output_config: { effort: "low" },
      system: relayPrompt(found.relay),
      tools: RELAY_TOOLS,
      messages: history,
    });
    if (onText) stream.on("text", (t) => onText(t));
    const res = await stream.finalMessage();
    const text = res.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("").trim();
    if (text) reply = reply ? `${reply} ${text}` : text;
    const calls = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (res.stop_reason !== "tool_use" || !calls.length) break;
    history.push({ role: "assistant", content: res.content });
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const c of calls) {
      const msg = String((c.input as { message?: string }).message ?? "").trim();
      let out = "Nothing to pass on.";
      try {
        if (msg) out = await passBack(found, msg);
      } catch (e) {
        out = "Couldn't send it just now; it's in the call notes.";
        console.error("relay pass-back failed", String((e as Error).message ?? e));
      }
      results.push({ type: "tool_result", tool_use_id: c.id, content: out });
    }
    history.push({ role: "user", content: results });
    // Already acknowledged out loud: don't make the caller wait for a second answer.
    if (text) break;
    if (onText) onText(" ");
  }
  const lines = [...relayHistory(found.relay, incoming), { role: "assistant" as const, content: reply }]
    .filter((t) => typeof t.content === "string" && t.content !== "(call connected)" && t.content !== "(silence)")
    .map((t) => `${t.role === "user" ? found.relay.name : "Martha"}: ${t.content}`);
  const body = `Call with ${found.relay.name}. Message delivered: "${found.relay.message}"\n\n${lines.join("\n")}`;
  const db = adminClient();
  // quick_notes.source allows app/chat/voice/partner: call transcripts are "voice", tagged "call".
  if (found.relay.noteId) {
    const { error } = await db.from("quick_notes").update({ body }).eq("id", found.relay.noteId);
    if (error) console.error("relay note update failed", error.message);
  } else {
    const { data, error } = await db.from("quick_notes").insert({ body, source: "voice", tags: ["call"] }).select("id").single();
    if (error) console.error("relay note insert failed", error.message);
    if (data) await setState(found.key, { ...found.relay, noteId: data.id });
  }
  return reply;
}
