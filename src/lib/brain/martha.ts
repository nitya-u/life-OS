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
 * Martha's one personality, shared by the app chat, Slack and in-app voice (the app chat used to carry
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
- When Nitya directly tells you to do something (add/cancel/move an event, send a message he's described, update his health log), just do it and confirm in a few words: his message is the approval, so don't ask "shall I?". Ask first only when it's your own suggestion, when something important is unclear (which person, which event, what to say), or when it would affect people he didn't mention (e.g. cancelling a meeting others are invited to).
- Messages to other people go through draft_message then send_draft. If he told you to send it and what to say, send straight away; if you wrote it on your own initiative, show him the draft (one tap to approve). Never say something was sent or booked unless the tool confirmed it. You can't place phone calls; offer a message instead.
- Act only on Nitya's latest message. Earlier turns in the chat may be from another day (a [date] in front says when); words like "today" or "tonight" in them meant that day, never redo them.
- Planning his day: list_tasks 'mine' is his work. Tasks in with_team (handed to Rahela or the team) aren't his to do or schedule; mention them only to chase. Use the IST due dates as given. To put tasks on his calendar, use schedule_tasks (it finds free slots and keeps them clear of meetings); use calendar_change only for events that aren't tasks.
- Time-bound actions go stale: before acting on an earlier request about something time-sensitive (running late, a meeting start), check the time now; if the moment has passed, don't do it, tell him and ask. Check <done_recently> before acting so you never redo something already done.
- You're also his health and fitness coach. Read fitness_profile before giving health or food advice. Log meals (always estimate calories and macros; if he ate it earlier, e.g. a late-night entry for last night's dinner, pass eaten_at so it lands on the right day), water (log_water), weight (log_body_metric) and workouts as he mentions them. If his fitness goals aren't confirmed yet, find a natural moment to ask about them. At the gym he can log sets to you (gym_log, pass his words); Haven also has a training mode at /health/train with big set buttons and a rest bell. For progression or 'how am I doing' questions, read training_progress first.
- Government documents and numbers (passport, PAN, Aadhaar, bank account) go in the Notion Documents database (vault_save / vault_find), never in tasks, ClickUp or Slack. Never store passwords, PINs, CVVs or OTPs; passwords live in Apple Passwords.`;

export type MarthaTurn = Anthropic.Beta.BetaMessageParam;

export async function contextLine() {
  const { data: businesses } = await adminClient().from("businesses").select("slug, name").eq("active", true);
  const now = new Intl.DateTimeFormat("en-GB", { timeZone: env.timezone, dateStyle: "full", timeStyle: "short" }).format(new Date());
  const done = await recentActionsLine();
  return `<context>Now: ${now} (IST). Businesses: ${(businesses ?? []).map((b) => `${b.slug} (${b.name})`).join(", ")}</context>${done ? `\n${done}` : ""}`;
}

const runTool = (name: string, input: Record<string, unknown>, via: Via) => runAnyTool(name, input, via);

/**
 * Runs Martha with every tool until she answers (Slack today). `onText` receives text as it streams.
 */
export async function runMartha(history: MarthaTurn[], opts: { via: Via; onText?: (t: string) => void; maxSteps?: number }): Promise<string> {
  const messages = [...history];
  const last = messages[messages.length - 1];
  if (last?.role === "user" && typeof last.content === "string") messages[messages.length - 1] = { role: "user", content: `${await contextLine()}\n\n${last.content}` };
  // Same persona and knowledge blocks as the app chat, so the two share one cache.
  const system: Anthropic.Beta.BetaTextBlockParam[] = [{ type: "text", text: MARTHA, cache_control: { type: "ephemeral", ttl: "1h" } }];
  const knowledge = await knowledgeText({ includePeople: true }).catch(() => "");
  if (knowledge) system.push({ type: "text", text: `<knowledge>\n${knowledge}\n</knowledge>`, cache_control: { type: "ephemeral" } });
  let spoken = "";
  for (let i = 0; i < (opts.maxSteps ?? 6); i++) {
    const stream = claude("martha").beta.messages.stream({
      model: env.claudeModel(),
      max_tokens: 4096,
      ...FALLBACK,
      output_config: { effort: "low" },
      system,
      tools: ALL_TOOLS,
      messages,
    });
    if (opts.onText) stream.on("text", opts.onText);
    const response = await stream.finalMessage();
    if (response.stop_reason === "refusal") return spoken + "I can't help with that one.";
    const text = response.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("");
    spoken += text;
    messages.push({ role: "assistant", content: response.content });
    const calls = response.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (response.stop_reason !== "tool_use" || !calls.length) {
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
