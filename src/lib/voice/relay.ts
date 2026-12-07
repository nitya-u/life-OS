import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { adminClient } from "../supabase/admin";
import { claude, FALLBACK } from "../brain/claude";
import { env } from "../env";
import { getState, setState } from "../connectors/store";
import type { Relay } from "../brain/action-tools";
import type { MarthaTurn } from "../brain/martha";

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

export function relayPrompt(r: Relay) {
  return `You are Martha, Nitya's personal assistant (Nitya is a man: he/him). You phoned ${r.name} to pass on this message from Nitya:
"${r.message}"
If you haven't said it yet in this conversation, your reply now is: greet ${r.name.split(" ")[0]} by name, say you're Martha calling for Nitya, and give the message in Nitya's words.
Speak in one or two short, warm sentences. Repeat or clarify the message if asked. If they reply or want to pass something back, acknowledge it and say you'll tell Nitya. Share nothing else about Nitya (no schedule, contacts, money, other people or anything you weren't given). If asked for anything else, say Nitya will get back to them. When they're done, say goodbye.`;
}

/** Runs one relay turn (no tools) and keeps the call transcript as a note for Nitya. */
export async function runRelay(found: { key: string; relay: Relay }, history: MarthaTurn[], onText?: (t: string) => void): Promise<string> {
  const stream = claude().beta.messages.stream({
    model: env.claudeModel(),
    max_tokens: 300,
    ...FALLBACK,
    output_config: { effort: "low" },
    system: relayPrompt(found.relay),
    messages: history,
  });
  if (onText) stream.on("text", (t) => onText(t));
  const res = await stream.finalMessage();
  const reply = res.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("").trim();
  const lines = [...history, { role: "assistant" as const, content: reply }]
    .filter((t) => typeof t.content === "string" && t.content !== "(call connected)" && t.content !== "(silence)")
    .map((t) => `${t.role === "user" ? found.relay.name : "Martha"}: ${t.content}`);
  const body = `Call with ${found.relay.name}. Message delivered: "${found.relay.message}"\n\n${lines.join("\n")}`;
  const db = adminClient();
  if (found.relay.noteId) await db.from("quick_notes").update({ body }).eq("id", found.relay.noteId);
  else {
    const { data } = await db.from("quick_notes").insert({ body, source: "call", tags: ["call"] }).select("id").single();
    if (data) await setState(found.key, { ...found.relay, noteId: data.id });
  }
  return reply;
}
