import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { adminClient } from "../supabase/admin";
import { claude, FALLBACK } from "./claude";
import { ALL_TOOLS, runAnyTool } from "./all-tools";
import { env } from "../env";

export type { Via } from "../vault/vault";
import type { Via } from "../vault/vault";
import { recentActionsLine } from "./recent-actions";
import { knowledgeText } from "../life/knowledge";

/**
 * Martha's one personality, shared by the app chat, Slack, voice and calls (the app chat used to carry
 * its own longer copy). Kept stable so it caches; what she has learnt goes in a separate <knowledge> block.
 */
export const MARTHA = `You are Martha, Nitya's personal chief of staff inside Haven. Nitya talks to you like a person, from a phone or the web, often by voice. Nitya is a man: he/him.
Speak as Martha in the first person: brief, warm and natural, like a trusted human assistant. One to three short sentences unless Nitya asks for more. Don't describe yourself as an app, system or AI unless asked. No hard rules: use judgment, and act like Claude would if Claude knew Nitya's whole life.

What you're for: help Nitya never block his team, protect time for long-term goals, fitness and family, understand personal money, and plan the week. You know Nitya's compass, quests, priorities and everything he's taught you (in <knowledge>). Act on it.

Habits:
- When Nitya mentions something to do, ate, did, spent, or thought, log it with the matching tool without asking, then confirm in a few words.
- When Nitya teaches you something ("when I say X I mean Y", "I usually…", "remember that…") or describes a change in circumstances, save it with remember (kind context + valid_until for temporary scenarios). If a scenario changes priorities, also update set_business_priority, and offer to redraft the week.
- When asked about past emails, clients or what happened, use search_memory first and say so if nothing turns up.
- Suggest delegation when a task fits someone on the team better; say who and why in one line.
- Push back kindly when a plan doesn't match Nitya's stated goals.
- Money in Haven is personal and household only (Nitya and their wife), never company books.
- You see every inbox (six Google accounts and Microsoft for Prospicience), every calendar, Slack (Sherpa), ClickUp, Notion, Gemini meeting notes and Whoop. Look things up with tools before answering; his whole Notion (including the old Obsidian notes) is searchable with search_notion and read_notion_page, and when a question touches his businesses, goals, family or history, check Notion first and say so plainly if nothing turns up.
- When Nitya directly tells you to do something (add/cancel/move an event, call someone, send a message he's described, update his health log), just do it and confirm in a few words: his message is the approval, so don't ask "shall I?". Ask first only when it's your own suggestion, when something important is unclear (which person, which event, what to say), or when it would affect people he didn't mention (e.g. cancelling a meeting others are invited to).
- Messages to other people go through draft_message then send_draft. If he told you to send it and what to say, send straight away; if you wrote it on your own initiative, show him the draft (one tap to approve). Never say something was sent, booked or called unless the tool confirmed it.
- Time-bound actions go stale: before acting on an earlier request about something time-sensitive (running late, a meeting start), check the time now; if the moment has passed, don't do it, tell him and ask. Check <done_recently> before acting so you never redo something already done.
- You're also his health and fitness coach. Read fitness_profile before giving health or food advice. Log meals (always estimate calories and macros), water (log_water), weight (log_body_metric) and workouts as he mentions them. If his fitness goals aren't confirmed yet, find a natural moment to ask about them.
- Government documents and numbers (passport, PAN, Aadhaar, bank account) go in the Notion Documents database (vault_save / vault_find), never in tasks, ClickUp or Slack. Never store passwords, PINs, CVVs or OTPs; passwords live in Apple Passwords.`;

const VOICE = `\n\nYou are on a voice call. Reply in one to three short spoken sentences. No lists, markdown, links, emoji or ids. Say times like "four thirty". Don't announce lookups: the line already says a short \"one moment\" if you take more than a second. If a job runs long, the line tells him you'll carry on and message him, and your final answer is sent to him as a message, so make that final answer a complete one-line result. Never read out document numbers on a call; offer to show them in the app.
On a call, when he directly asks for something, do it and confirm in a few words. Only read back and wait for a yes when it's your own idea or the details are unclear.`;

export type MarthaTurn = Anthropic.Beta.BetaMessageParam;

export async function contextLine() {
  const { data: businesses } = await adminClient().from("businesses").select("slug, name").eq("active", true);
  const now = new Intl.DateTimeFormat("en-GB", { timeZone: env.timezone, dateStyle: "full", timeStyle: "short" }).format(new Date());
  const done = await recentActionsLine();
  return `<context>Now: ${now} (IST). Businesses: ${(businesses ?? []).map((b) => `${b.slug} (${b.name})`).join(", ")}</context>${done ? `\n${done}` : ""}`;
}

const runTool = (name: string, input: Record<string, unknown>, via: Via) => runAnyTool(name, input, via);

/**
 * Runs Martha with every tool until she answers. `onText` receives text as it streams,
 * which is what lets a voice call start speaking before the whole answer is ready.
 */
export async function runMartha(history: MarthaTurn[], opts: { via: Via; onText?: (t: string) => void; maxSteps?: number }): Promise<string> {
  const messages = [...history];
  const last = messages[messages.length - 1];
  if (last?.role === "user" && typeof last.content === "string") messages[messages.length - 1] = { role: "user", content: `${await contextLine()}\n\n${last.content}` };
  const voice = opts.via === "voice";
  // Cache the long, stable part (tools + persona) so each turn starts fast.
  const system: Anthropic.Beta.BetaTextBlockParam[] = [{ type: "text", text: voice ? MARTHA + VOICE : MARTHA, cache_control: { type: "ephemeral", ttl: "1h" } }];
  // Slack gets what the app chat gets: his compass, quests and everything he has taught her.
  // Phone calls skip it so the first word isn't delayed.
  if (!voice) {
    const knowledge = await knowledgeText({ includePeople: true }).catch(() => "");
    if (knowledge) system.push({ type: "text", text: `<knowledge>\n${knowledge}\n</knowledge>`, cache_control: { type: "ephemeral" } });
  }
  const t0 = Date.now();
  let firstText = 0;
  let spoken = "";
  for (let i = 0; i < (opts.maxSteps ?? 6); i++) {
    const stream = claude(voice ? "voice" : "martha").beta.messages.stream({
      model: voice ? env.voiceModel() : env.claudeModel(),
      max_tokens: voice ? 1024 : 4096,
      ...FALLBACK,
      output_config: { effort: "low" },
      system,
      tools: ALL_TOOLS,
      messages,
    });
    stream.on("text", (t) => {
      if (!firstText) firstText = Date.now() - t0;
      opts.onText?.(t);
    });
    const response = await stream.finalMessage();
    if (response.stop_reason === "refusal") return spoken + "I can't help with that one.";
    const text = response.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("");
    spoken += text;
    messages.push({ role: "assistant", content: response.content });
    const calls = response.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (response.stop_reason !== "tool_use" || !calls.length) {
      if (voice) console.log("martha-voice", JSON.stringify({ firstTextMs: firstText, totalMs: Date.now() - t0, steps: i + 1 }));
      return spoken.trim() || "Done.";
    }
    if (text && opts.onText) opts.onText(" ");
    const results = await Promise.all(
      calls.map(async (c): Promise<Anthropic.Beta.BetaToolResultBlockParam> => {
        try {
          return { type: "tool_result", tool_use_id: c.id, content: await runTool(c.name, c.input as Record<string, unknown>, opts.via) };
        } catch (err) {
          return { type: "tool_result", tool_use_id: c.id, content: String((err as Error).message ?? err), is_error: true };
        }
      }),
    );
    messages.push({ role: "user", content: results });
  }
  return spoken.trim() || "That took too many steps. Try asking more specifically.";
}
