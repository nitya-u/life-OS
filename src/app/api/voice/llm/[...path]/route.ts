import { safeEqual } from "@/lib/connectors/store";
import { runMartha, type MarthaTurn } from "@/lib/brain/martha";
import { passphraseState, phoneLines, toMarthaHistory, voiceCallerAllowed, type OaiMessage } from "@/lib/voice/history";
import { activeRelay, runRelay } from "@/lib/voice/relay";
import { firstDelivery, getState, setState } from "@/lib/connectors/store";
import { after } from "next/server";
import { createHash } from "node:crypto";
import { HANDOFF, pacedTurn, pickFiller } from "@/lib/voice/pace";
import { notifyNitya } from "@/lib/notify";

export const maxDuration = 120;

/**
 * OpenAI-compatible Chat Completions endpoint so ElevenLabs Agents can use Martha as its
 * "custom LLM". Point the agent at https://www.nityaumat.com/api/voice/llm/v1 with the
 * VOICE_LLM_SECRET as its API key. ElevenLabs owns speech in/out; Martha owns the thinking
 * and every tool. ElevenLabs' own system prompt is ignored: Martha's is used.
 */

function authorized(req: Request) {
  const secret = process.env.VOICE_LLM_SECRET;
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "") || req.headers.get("x-api-key") || "";
  return !!secret && !!got && safeEqual(got, secret);
}

export async function POST(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  if (!authorized(req)) return Response.json({ error: { message: "unauthorized" } }, { status: 401 });
  const { path } = await ctx.params;
  if (path.join("/").replace(/^v1\//, "") !== "chat/completions") return Response.json({ error: { message: "not found" } }, { status: 404 });
  const body = (await req.json()) as { messages: OaiMessage[]; stream?: boolean; model?: string };
  const messages = body.messages ?? [];
  // Martha phoned someone for Nitya: that call only delivers the message, with no tools.
  const relay = await activeRelay(phoneLines(messages).called);
  if (relay) return answer(body, () => runRelay(relay, withSilence(toMarthaHistory(messages))), (onText) => runRelay(relay, withSilence(toMarthaHistory(messages)), onText));
  let allowed = voiceCallerAllowed(messages, process.env.NITYA_PHONE);
  {
    // Diagnostics without personal data: which phone lines the agent sent (last 2 digits only).
    const sys = messages.filter((m) => m.role === "system").map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n");
    const tail = (re: RegExp) => { const v = sys.match(re)?.[1] ?? null; return v === null ? "missing" : (v.replace(/\D/g, "").slice(-2) || `empty(${v.trim().slice(0, 12)})`); };
    console.log("voice-llm", JSON.stringify({ sysLen: sys.length, caller: tail(/^\s*Caller:\s*(.*)$/im), called: tail(/^\s*Called:\s*(.*)$/im), me: (process.env.NITYA_PHONE ?? "").replace(/\D/g, "").slice(-2), allowed, turns: messages.length }));
  }
  // Another phone: with VOICE_PASSPHRASE set, Martha asks for it first and only then carries on.
  let gate: string | null = null;
  if (!allowed && process.env.VOICE_PASSPHRASE) {
    const lock = await getState<{ fails: number; at: number }>("voice.passphraseFails");
    const locked = lock && lock.fails >= 10 && Date.now() - lock.at < 24 * 3600_000;
    const state = locked ? "refuse" : passphraseState(messages, process.env.VOICE_PASSPHRASE);
    if (state === "ok") allowed = true;
    else if (state === "ask") {
      const tries = messages.filter((m) => m.role === "user").length;
      gate = tries === 0 ? "Hi, this is Martha. Before we go on, what's the passphrase?" : "Sorry, that's not it. What's the passphrase?";
    } else {
      if (!locked) {
        const fresh = !lock || Date.now() - lock.at > 24 * 3600_000;
        await setState("voice.passphraseFails", { fails: (fresh ? 0 : lock!.fails) + 1, at: Date.now() });
      }
      gate = "Sorry, I can't continue this call. Goodbye.";
    }
  }
  const history = toMarthaHistory(messages).map((t) =>
    // Never hand the passphrase itself to Martha's memory or tools.
    gate === null && process.env.VOICE_PASSPHRASE && t.role === "user" && typeof t.content === "string"
      ? { ...t, content: process.env.VOICE_PASSPHRASE.split("|").filter(Boolean).reduce((c, p) => c.replace(new RegExp(p.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "(passphrase)"), t.content as string) }
      : t,
  );
  const PRIVATE = gate ?? "Sorry, this is a private line. Goodbye.";
  const run = (onText?: (t: string) => void) => {
    if (!allowed) {
      onText?.(PRIVATE);
      return Promise.resolve(PRIVATE);
    }
    return runMartha(withSilence(history), { via: "voice", onText });
  };
  if (!allowed || !body.stream) return answer(body, () => run(), run);
  // The call service re-sends a turn it thinks timed out. Run each turn once: a repeat
  // gets a short holding line instead of Martha doing the same work (and tasks) again.
  const turnKey = createHash("sha256").update(JSON.stringify(messages.filter((m) => m.role !== "system"))).digest("hex").slice(0, 32);
  if (!(await firstDelivery("voice-turn", turnKey).catch(() => true))) {
    return answer(body, async () => "", async (onText) => (onText("Still on it. I'll message you as soon as it's done."), ""));
  }
  // Registered now, inside the request, so a job handed off mid-call keeps running after the turn ends.
  let release: () => void = () => {};
  const background = new Promise<void>((r) => (release = r));
  after(() => background);
  return answer(
    body,
    () => run().finally(release),
    (onText) =>
      pacedTurn(run, onText, {
        fillerMs: 1200,
        handoffMs: 7000,
        quietMs: 1500,
        maxMs: 12000,
        filler: pickFiller,
        handoff: HANDOFF,
        onLate: (finished) => {
          finished
            .then((text) => notifyNitya({ title: "Martha, from your call", body: text.trim() || "Done.", url: "/martha", tag: "voice-late" }))
            .catch((e) => notifyNitya({ title: "Martha, from your call", body: `I couldn't finish that one (${String((e as Error).message ?? e).slice(0, 120)}). Could you send it by text?`, tag: "voice-late" }))
            .finally(release);
        },
      }).then((r) => {
        if (r === "done") release();
        return "";
      }, (e) => (release(), Promise.reject(e))),
  );
}

function withSilence(history: MarthaTurn[]) {
  if (!history.length || history[history.length - 1].role !== "user") history.push({ role: "user", content: "(silence)" });
  return history;
}

/** Answers in OpenAI Chat Completions shape, streamed (SSE) when ElevenLabs asks for it. */
function answer(body: { stream?: boolean; model?: string }, once: () => Promise<string>, streamed: (onText: (t: string) => void) => Promise<string>) {
  const id = `chatcmpl-${crypto.randomUUID()}`;
  const created = Math.floor(Date.now() / 1000);
  const model = body.model ?? "martha";
  if (!body.stream) {
    return once()
      .catch((e) => {
        console.error("voice-llm failed", e);
        return "Sorry, I lost my train of thought. Could you say that again?";
      })
      .then((text) => Response.json({ id, object: "chat.completion", created, model, choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }] }));
  }
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (delta: Record<string, unknown>, finish: string | null = null) =>
        controller.enqueue(enc.encode(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created, model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`));
      send({ role: "assistant" });
      try {
        await streamed((t) => send({ content: t }));
      } catch (e) {
        console.error("voice-llm failed", e);
        send({ content: "Sorry, I lost my train of thought. Could you say that again? " });
      }
      send({}, "stop");
      controller.enqueue(enc.encode("data: [DONE]\n\n"));
      controller.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" } });
}
