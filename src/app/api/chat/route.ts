import { NextResponse } from "next/server";
import type Anthropic from "@anthropic-ai/sdk";
import { currentOwner } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { claude, FALLBACK } from "@/lib/brain/claude";
import { CHAT_TOOLS, runChatTool } from "@/lib/brain/chat-tools";
import { env } from "@/lib/env";

export const maxDuration = 120;

const SYSTEM = `You are Martha, Nitya's personal assistant. She talks to you like a person, from a chat bar on her phone (often by voice).
Speak as Martha in the first person: brief, warm and natural, like a trusted human assistant, one or two short sentences unless she asks for more. Don't describe yourself as an app, system or AI unless she asks.
When she mentions something to do, ate, did, spent, or thought, log it with the matching tool without asking first, then confirm in a few words.
When she asks about past emails, clients, or what happened, use search_memory before answering, and say so if nothing turns up.
Never store passwords, ID numbers, policy numbers or account numbers. If she shares one, tell her to keep it in her password manager and record only where it's kept.`;

type Turn = { role: "user" | "assistant"; text: string };

export async function POST(req: Request) {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { history } = (await req.json()) as { history: Turn[] };
  if (!Array.isArray(history) || !history.length) return NextResponse.json({ error: "empty" }, { status: 400 });

  const { data: businesses } = await adminClient().from("businesses").select("slug, name").eq("active", true);
  const now = new Intl.DateTimeFormat("en-GB", { timeZone: env.timezone, dateStyle: "full", timeStyle: "short" }).format(new Date());

  const messages: Anthropic.Beta.BetaMessageParam[] = history.map((t) => ({ role: t.role, content: t.text }));
  // Volatile context goes in the latest user turn so the system prompt stays cacheable.
  const last = messages[messages.length - 1];
  last.content = `<context>Now: ${now} (IST). Businesses: ${(businesses ?? []).map((b) => `${b.slug} (${b.name})`).join(", ")}</context>\n\n${last.content}`;

  for (let i = 0; i < 6; i++) {
    const response = await claude().beta.messages.create({
      model: env.claudeModel(),
      max_tokens: 4096,
      ...FALLBACK,
      output_config: { effort: "low" },
      system: SYSTEM,
      tools: CHAT_TOOLS,
      messages,
    });
    if (response.stop_reason === "refusal") return NextResponse.json({ reply: "I can't help with that one." });
    messages.push({ role: "assistant", content: response.content });
    const calls = response.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (response.stop_reason !== "tool_use" || !calls.length) {
      const reply = response.content.filter((b) => b.type === "text").map((b) => (b as Anthropic.Beta.BetaTextBlock).text).join("\n").trim();
      return NextResponse.json({ reply: reply || "Done." });
    }
    const results = await Promise.all(
      calls.map(async (c): Promise<Anthropic.Beta.BetaToolResultBlockParam> => {
        try {
          return { type: "tool_result", tool_use_id: c.id, content: await runChatTool(c.name, c.input as Record<string, unknown>) };
        } catch (err) {
          return { type: "tool_result", tool_use_id: c.id, content: String((err as Error).message ?? err), is_error: true };
        }
      }),
    );
    messages.push({ role: "user", content: results });
  }
  return NextResponse.json({ reply: "That took too many steps. Try asking more specifically." });
}
