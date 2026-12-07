import { safeEqual } from "@/lib/connectors/store";
import { runMartha } from "@/lib/brain/martha";
import { toMarthaHistory, voiceCallerAllowed, type OaiMessage } from "@/lib/voice/history";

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
  const allowed = voiceCallerAllowed(body.messages ?? [], process.env.NITYA_PHONE);
  const history = toMarthaHistory(body.messages ?? []);
  if (!history.length || history[history.length - 1].role !== "user") history.push({ role: "user", content: "(silence)" });
  const id = `chatcmpl-${crypto.randomUUID()}`;
  const created = Math.floor(Date.now() / 1000);
  const model = body.model ?? "martha";

  const PRIVATE = "Sorry, this is a private line. Goodbye.";

  if (!body.stream) {
    const text = allowed ? await runMartha(history, { via: "voice" }) : PRIVATE;
    return Response.json({ id, object: "chat.completion", created, model, choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }] });
  }

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (delta: Record<string, unknown>, finish: string | null = null) =>
        controller.enqueue(enc.encode(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created, model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`));
      send({ role: "assistant" });
      try {
        if (!allowed) send({ content: PRIVATE });
        else await runMartha(history, { via: "voice", onText: (t) => send({ content: t }) });
      } catch {
        send({ content: "Sorry, I lost my train of thought. Could you say that again? " });
      }
      send({}, "stop");
      controller.enqueue(enc.encode("data: [DONE]\n\n"));
      controller.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" } });
}
