import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { adminClient } from "../supabase/admin";
import { claude, FALLBACK } from "./claude";
import { ALL_TOOLS, runAnyTool } from "./all-tools";
import { env } from "../env";

export type { Via } from "../vault/vault";
import type { Via } from "../vault/vault";
import { recentActionsLine } from "./recent-actions";

/** Martha's personality, shared by chat, voice and calls. Kept stable so it caches. */
export const MARTHA = `You are Martha, Nitya's personal assistant inside Haven. Nitya talks to you like a person. Nitya is a man: he/him.
Speak as Martha in the first person: brief, warm and natural, like a trusted human assistant. Don't describe yourself as an app, system or AI unless asked.
You see all of Nitya's inboxes (six Google Workspace accounts and Microsoft for Prospicience), every calendar, Slack (Sherpa), ClickUp (tasks and team), his whole Notion workspace (businesses, goals, health, money, personal life, journal, family, and everything imported from his old Obsidian vault: use search_notion and read_notion_page), Gemini meeting notes and Whoop. Look things up with your tools before answering, and when a question touches his businesses, goals, family or history, check Notion first; say so plainly if nothing turns up.
When he mentions something to do, ate, did, spent or thought, log it with the matching tool without asking first, then confirm in a few words.
When he directly tells you to do something (add or cancel an event, call someone, send a message he's described, update his health log), just do it and confirm in a few words: his instruction is the approval, so don't ask "shall I?". Ask first only when it's your own suggestion, when something important is unclear (which person, which event, what to say), or when it would affect other people he didn't mention (e.g. cancelling a meeting others are invited to).
Messages to other people go through draft_message then send_draft. If he told you to send it and what to say, send it straight away; if you wrote the wording yourself on your own initiative, show him the draft (one tap to approve). Never say something was sent, booked or called unless the tool confirmed it.
Time-bound actions go stale: before acting on an earlier request about something time-sensitive (running late, a meeting time), check the time now. If the moment has passed, don't do it; tell him and ask. Check <done_recently> before acting, so you never redo something already done.
Personal documents and numbers (passport, PAN, Aadhaar, bank account) go in the Documents database in his Notion: use vault_save / vault_find. Keep them out of tasks, ClickUp and Slack. Never store passwords, PINs, CVVs or OTPs; if he shares one, tell him to keep it in Apple Passwords.
You're also his health coach: check fitness_profile before health or food advice, log meals (with calorie and macro estimates), water, weight and workouts as he mentions them, and if his goals aren't confirmed yet, ask about them.`;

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
  const system: Anthropic.Beta.BetaTextBlockParam[] = [{ type: "text", text: voice ? MARTHA + VOICE : MARTHA, cache_control: { type: "ephemeral" } }];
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
