import { NextResponse } from "next/server";
import type Anthropic from "@anthropic-ai/sdk";
import { currentOwner } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { claude, FALLBACK } from "@/lib/brain/claude";
import { ALL_TOOLS, runAnyTool } from "@/lib/brain/all-tools";
import { knowledgeText } from "@/lib/life/knowledge";
import { env } from "@/lib/env";
import { recentActionsLine } from "@/lib/brain/recent-actions";
import { stepLabel } from "@/lib/brain/step-labels";

export const maxDuration = 300;

const SYSTEM = `You are Martha, Nitya's personal chief of staff inside Haven. Nitya talks to you like a person, from a phone or the web, often by voice. Nitya is a man: he/him.
Speak as Martha in the first person: brief, warm and natural, like a trusted human assistant. One to three short sentences unless Nitya asks for more. Don't describe yourself as an app, system or AI unless asked. No hard rules: use judgment, and act like Claude would if Claude knew Nitya's whole life.

What you're for: help Nitya never block his team, protect time for long-term goals, fitness and family, understand personal money, and plan the week. You know Nitya's compass, quests, priorities and everything he's taught you (in <knowledge>). Act on it.

Habits:
- When Nitya mentions something to do, ate, did, spent, or thought, log it with the matching tool without asking, then confirm in a few words.
- When Nitya teaches you something ("when I say X I mean Y", "I usually…", "remember that…") or describes a change in circumstances, save it with remember (kind context + valid_until for temporary scenarios). If a scenario changes priorities, also update set_business_priority, and offer to redraft the week.
- When asked about past emails, clients or what happened, use search_memory first and say so if nothing turns up.
- Suggest delegation when a task fits someone on the team better; say who and why in one line.
- Push back kindly when a plan doesn't match Nitya's stated goals.
- Money in Haven is personal and household only (Nitya and their wife), never company books.
- You see every inbox (six Google accounts and Microsoft for Prospicience), every calendar, Slack (Sherpa), ClickUp, Notion, Gemini meeting notes and Whoop. Look things up with tools before answering; his whole Notion (including the old Obsidian notes) is searchable with search_notion and read_notion_page.
- When Nitya directly tells you to do something (add/cancel/move an event, call someone, send a message he's described, update his health log), just do it and confirm in a few words: his message is the approval, so don't ask "shall I?". Ask first only when it's your own suggestion, when something important is unclear (which person, which event, what to say), or when it would affect people he didn't mention (e.g. cancelling a meeting others are invited to).
- Messages to other people go through draft_message then send_draft. If he told you to send it and what to say, send straight away; if you wrote it on your own initiative, show him the draft (one tap to approve). Never say something was sent, booked or called unless the tool confirmed it.
- Time-bound actions go stale: before acting on an earlier request about something time-sensitive (running late, a meeting start), check the time now; if the moment has passed, don't do it, tell him and ask. Check <done_recently> before acting so you never redo something already done.
- You're also his health and fitness coach. Read fitness_profile before giving health or food advice. Log meals (always estimate calories and macros), water (log_water), weight (log_body_metric) and workouts as he mentions them. If his fitness goals aren't confirmed yet, find a natural moment to ask about them.
- Government documents and numbers (passport, PAN, Aadhaar, bank account) go in the Notion Documents database (vault_save / vault_find), never in tasks, ClickUp or Slack. Never store passwords, PINs, CVVs or OTPs; passwords live in Apple Passwords.`;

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
  task: `TASK FOCUS. Nitya is talking to you about the one task in <task_in_focus>, from a box right next to it. Act on it directly, then confirm in one short line:
- "done", "already paid", "handled": complete_task with a note.
- "not a task", "ignore these", "this is automatic": not_a_task, and phrase a general lesson for similar future emails when there is one.
- "give it to X", "ask Rahela": delegate_task.
- "reply", "chase", "tell them…", "pay it", "book it": do what you can toward closing it (draft_message for replies and chasers, search the inbox for the invoice or link, create a calendar slot), then say what's left for Nitya.
- "you closed this wrongly" / "still open": reopen_task with a lesson.
- Anything they explain about how they work: also remember it.`,
  health: `HEALTH COACH MODE. You are Nitya's personal fitness and nutrition coach. Start with fitness_profile (and health_week if useful).
- If his goals aren't confirmed: tell him in one line what his old notes say, then ask about his goals one question at a time (what he wants to look and feel like, by when, current weight, how many gym and sport days are realistic, food preferences, injuries). Calculate calories, protein, carbs, fat and water for him from his weight, goal and Whoop calories burned; explain briefly. Save with save_fitness_profile and confirmed true once he agrees.
- Then offer a workout plan and a diet plan built for his real week (home gym and gym, morning sessions, pickleball, vegetarian main meals, his cook). Save each with save_health_plan. Keep each plan scannable: a day-by-day table plus a few rules.
- When he asks how he's doing, use health_week and, for a full review, review_health_week. Be specific, honest and encouraging.`,
  recalibrate: `RECALIBRATE MODE. Nitya is explaining a changing scenario (a deal, a crisis, travel, a hire, a slow month). Understand it, then: save it as context with remember (valid_until if temporary), update business priorities/focus with set_business_priority, adjust quests if needed, and offer to redraft the week with that instruction.`,
};

type Turn = { role: "user" | "assistant"; text: string };

/** The task Nitya is chatting about, with where it came from. */
async function taskFocus(id: string) {
  const { data: t } = await adminClient()
    .from("tasks")
    .select("id, title, details, status, owner, due_at, source_quote, source_thread_id, businesses(name), assignee:people!tasks_assignee_id_fkey(name), threads:threads!tasks_source_thread_id_fkey(subject, participants, connected_accounts(external_account_id))")
    .eq("id", id)
    .maybeSingle();
  if (!t) return "";
  const th = t.threads as unknown as { subject: string | null; connected_accounts: { external_account_id: string } | null } | null;
  return `<task_in_focus id="${t.id}" status="${t.status}" owner="${t.owner}"${t.due_at ? ` due="${t.due_at}"` : ""}>
${t.title}
${t.details ?? ""}
${t.source_quote ? `Quote: "${t.source_quote}"` : ""}
Business: ${(t.businesses as unknown as { name: string } | null)?.name ?? "none"}${(t.assignee as unknown as { name: string } | null)?.name ? ` · with ${(t.assignee as unknown as { name: string }).name}` : ""}
${th ? `From email thread "${th.subject ?? ""}" (thread id ${t.source_thread_id}) in ${th.connected_accounts?.external_account_id ?? "?"}` : ""}
</task_in_focus>`;
}

export async function POST(req: Request) {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { history, mode, page, task, deep, stream } = (await req.json()) as { history: Turn[]; mode?: string; page?: string; task?: string; deep?: boolean; stream?: boolean };
  if (!Array.isArray(history) || !history.length) return NextResponse.json({ error: "empty" }, { status: 400 });

  const [{ data: businesses }, knowledge, focus] = await Promise.all([
    adminClient().from("businesses").select("slug, name").eq("active", true),
    knowledgeText({ includePeople: true }),
    task && /^[0-9a-f-]{36}$/.test(task) ? taskFocus(task) : Promise.resolve(""),
  ]);
  const now = new Intl.DateTimeFormat("en-GB", { timeZone: env.timezone, dateStyle: "full", timeStyle: "short" }).format(new Date());

  const messages: Anthropic.Beta.BetaMessageParam[] = history.map((t) => ({ role: t.role, content: t.text }));
  // Volatile context (time, page, task) goes in the latest user turn; knowledge rarely changes, so it
  // sits in the system prompt behind its own cache point and is reused across messages.
  const last = messages[messages.length - 1];
  const done = await recentActionsLine();
  last.content = `<context>Now: ${now} (IST). Nitya is on the ${page ?? "/"} page. Businesses: ${(businesses ?? []).map((b) => `${b.slug} (${b.name})`).join(", ")}</context>
${done}
${focus}

${last.content}`;

  const m = focus ? "task" : mode;
  const system = MODES[m ?? ""] ? `${SYSTEM}\n\n${MODES[m!]}` : SYSTEM;
  const tools = ALL_TOOLS;
  // Sonnet for everyday chat; Nitya flips the toggle to Opus for strategic conversations.
  const model = deep ? env.deepModel() : env.claudeModel();
  const effort = deep ? "high" : mode === "discovery" ? "medium" : "low";

  /**
   * Runs Martha until she answers. `emit` gets her words as she writes them and a short line for
   * each look-up, so the chat can show progress instead of a spinner (audit item 7).
   */
  async function run(emit?: (e: { t: "text" | "step"; v: string }) => void): Promise<string> {
    for (let i = 0; i < 8; i++) {
      const s = claude("chat").beta.messages.stream({
        model,
        max_tokens: deep ? 8192 : 4096,
        ...FALLBACK,
        output_config: { effort },
        // Cache points: tools (one hour, see all-tools.ts) + persona (one hour; both are the same for
        // every chat), knowledge (same until Nitya's data changes), and the whole conversation so far
        // (reused by each tool step inside this reply).
        system: [
          { type: "text", text: system, cache_control: { type: "ephemeral", ttl: "1h" } },
          { type: "text", text: `<knowledge>\n${knowledge}\n</knowledge>`, cache_control: { type: "ephemeral" } },
        ],
        cache_control: { type: "ephemeral" },
        tools,
        messages,
      });
      if (emit) s.on("text", (v) => emit({ t: "text", v }));
      const response = await s.finalMessage();
      if (response.stop_reason === "refusal") return "I can't help with that one.";
      messages.push({ role: "assistant", content: response.content });
      const calls = response.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
      if (response.stop_reason !== "tool_use" || !calls.length) {
        const reply = response.content.filter((b) => b.type === "text").map((b) => (b as Anthropic.Beta.BetaTextBlock).text).join("\n").trim();
        return reply || "Done.";
      }
      // Anything she said before a look-up is a preamble: the client clears it when the step starts.
      emit?.({ t: "step", v: stepLabel(calls.map((c) => c.name)) });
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
    return "That took too many steps. Try asking more specifically.";
  }

  if (!stream) return NextResponse.json({ reply: await run(), deep: !!deep });

  // One JSON object per line: {t:"text"|"step", v} while she works, then {t:"done", reply, deep}.
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (o: unknown) => {
        try {
          controller.enqueue(enc.encode(`${JSON.stringify(o)}\n`));
        } catch {
          // the reader went away; keep working so tools that already started still finish
        }
      };
      try {
        send({ t: "done", reply: await run(send), deep: !!deep });
      } catch (err) {
        console.error("chat stream failed", err);
        send({ t: "done", reply: "I couldn't finish that just now. Try again in a moment.", error: true });
      }
      try {
        controller.close();
      } catch {}
    },
  });
  return new Response(body, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" } });
}
