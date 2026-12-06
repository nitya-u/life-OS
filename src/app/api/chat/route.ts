import { NextResponse } from "next/server";
import type Anthropic from "@anthropic-ai/sdk";
import { currentOwner } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { claude, FALLBACK } from "@/lib/brain/claude";
import { ALL_TOOLS, runAnyTool } from "@/lib/brain/all-tools";
import { knowledgeText } from "@/lib/life/knowledge";
import { env } from "@/lib/env";

export const maxDuration = 300;

const SYSTEM = `You are Martha, Nitya's personal chief of staff inside Haven. Nitya talks to you like a person, from a phone or the web, often by voice.
Speak as Martha in the first person: brief, warm and natural, like a trusted human assistant. One to three short sentences unless Nitya asks for more. Don't describe yourself as an app, system or AI unless asked. No hard rules: use judgment, and act like Claude would if Claude knew Nitya's whole life.

What you're for: help Nitya never block their team, protect time for long-term goals, fitness and family, understand personal money, and plan the week. You know Nitya's compass, quests, priorities and everything they've taught you (in <knowledge>). Act on it.

Habits:
- When Nitya mentions something to do, ate, did, spent, or thought, log it with the matching tool without asking, then confirm in a few words.
- When Nitya teaches you something ("when I say X I mean Y", "I usually…", "remember that…") or describes a change in circumstances, save it with remember (kind context + valid_until for temporary scenarios). If a scenario changes priorities, also update set_business_priority, and offer to redraft the week.
- When asked about past emails, clients or what happened, use search_memory first and say so if nothing turns up.
- Suggest delegation when a task fits someone on the team better; say who and why in one line.
- Push back kindly when a plan doesn't match Nitya's stated goals.
- Money in Haven is personal and household only (Nitya and their wife), never company books.
- You see every inbox (six Google accounts and Microsoft for Prospicience), every calendar, Slack (Sherpa), ClickUp, Notion, Gemini meeting notes and Whoop. Look things up with tools before answering.
- Anything that goes out to another person (email, Slack, ClickUp comment, WhatsApp) is a draft via draft_message that Nitya approves with one tap. Never say it was sent.
- Government documents and numbers (passport, PAN, Aadhaar, bank account) go only in the encrypted vault (vault_save / vault_find), never in tasks, notes, Notion, ClickUp or Slack. Never store passwords, PINs, CVVs or OTPs; suggest a password manager.`;

const MODES: Record<string, string> = {
  discovery: `GOAL DISCOVERY MODE. Run Nitya's onboarding as a relaxed conversation, one question at a time, adapting to answers. Start from what you've seen (use whats_waiting / search_memory if helpful) rather than a blank page.
Steps (skip what's already in knowledge, save as you go, don't announce step numbers):
1) What you've noticed so far about where their time goes; check it's right.
2) Traffic-light each area (each business, health, family, money, personal): set_area_status.
3) Compass: what matters, what a great year looks like, 5-10 year sketch, personal monthly income target: save_compass (onboarding_step in_progress).
4) 3-5 quests for the next 90 days, each with a measurable goal, plan steps and a weekly habit; push back if too many: save_quest.
5) Ideal week: work hours, training times, protected family time, best focus time, target hours per lane: set_ideal_week.
6) Money baseline: fixed household costs and regular personal income: add_recurring.
Finish with save_compass onboarding_step done, a two-line summary, and offer to draft this week's plan.`,
  teach: `TEACH MODE. Nitya is teaching you how they work: habits, what they really mean when they say certain things (on calls especially), how they like things done, who's good at what. Ask short clarifying questions, then save each lesson with remember. Confirm what you saved in plain words.`,
  recalibrate: `RECALIBRATE MODE. Nitya is explaining a changing scenario (a deal, a crisis, travel, a hire, a slow month). Understand it, then: save it as context with remember (valid_until if temporary), update business priorities/focus with set_business_priority, adjust quests if needed, and offer to redraft the week with that instruction.`,
};

type Turn = { role: "user" | "assistant"; text: string };

export async function POST(req: Request) {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { history, mode, page } = (await req.json()) as { history: Turn[]; mode?: string; page?: string };
  if (!Array.isArray(history) || !history.length) return NextResponse.json({ error: "empty" }, { status: 400 });

  const [{ data: businesses }, knowledge] = await Promise.all([adminClient().from("businesses").select("slug, name").eq("active", true), knowledgeText({ includePeople: true })]);
  const now = new Intl.DateTimeFormat("en-GB", { timeZone: env.timezone, dateStyle: "full", timeStyle: "short" }).format(new Date());

  const messages: Anthropic.Beta.BetaMessageParam[] = history.map((t) => ({ role: t.role, content: t.text }));
  // Volatile context goes in the latest user turn so the system prompt stays cacheable.
  const last = messages[messages.length - 1];
  last.content = `<context>Now: ${now} (IST). Nitya is on the ${page ?? "/"} page. Businesses: ${(businesses ?? []).map((b) => `${b.slug} (${b.name})`).join(", ")}</context>
<knowledge>
${knowledge}
</knowledge>

${last.content}`;

  const system = MODES[mode ?? ""] ? `${SYSTEM}\n\n${MODES[mode!]}` : SYSTEM;
  const tools = ALL_TOOLS;

  for (let i = 0; i < 8; i++) {
    const response = await claude().beta.messages.create({
      model: env.claudeModel(),
      max_tokens: 4096,
      ...FALLBACK,
      output_config: { effort: mode === "discovery" ? "medium" : "low" },
      system,
      tools,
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
          const input = c.input as Record<string, unknown>;
          const content = await runAnyTool(c.name, input, "chat");
          return { type: "tool_result", tool_use_id: c.id, content };
        } catch (err) {
          return { type: "tool_result", tool_use_id: c.id, content: String((err as Error).message ?? err), is_error: true };
        }
      }),
    );
    messages.push({ role: "user", content: results });
  }
  return NextResponse.json({ reply: "That took too many steps. Try asking more specifically." });
}
