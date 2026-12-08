import "server-only";
import { runMartha, type MarthaTurn } from "../brain/martha";
import { firstDelivery, getState, setState } from "../connectors/store";
import { marthaDm, slackApi, toMrkdwn, type SlackMessageEvent } from "./slack";

type Turn = { role: "user" | "assistant"; content: string };
type ChatState = { turns: Turn[]; at: number };
const KEY = "slack.chat";

/**
 * Nitya chatting with Martha in their Slack DM. Keeps the last 20 turns (a fresh
 * conversation after 12 quiet hours), shows "…" while she works, then edits in the answer.
 */
export async function handleMarthaDm(teamId: string, ev: SlackMessageEvent): Promise<"handled" | "not-mine"> {
  const dm = await marthaDm(teamId);
  if (!dm || ev.channel !== dm.channel) return "not-mine";
  if (ev.bot_id || ev.user !== dm.userId || (ev.subtype && ev.subtype !== "file_share") || !ev.text?.trim()) return "handled";
  // Slack sends this message twice (as Nitya's user event and Martha's bot event).
  if (!(await firstDelivery("slack-chat", `${ev.channel}:${ev.ts}`))) return "handled";

  const saved = await getState<ChatState>(KEY);
  const turns: Turn[] = saved && Date.now() - saved.at < 12 * 3600_000 ? saved.turns : [];
  const text = ev.text.replace(/<@[A-Z0-9]+>/g, "").trim();
  const history: MarthaTurn[] = [...turns, { role: "user", content: text }];

  const holder = await slackApi<{ ts: string }>("chat.postMessage", dm.botToken, { channel: dm.channel, text: "…" });
  let answer: string;
  try {
    answer = await runMartha(history, { via: "chat" });
  } catch (e) {
    console.error("slack martha failed", String((e as Error).message ?? e));
    answer = "Sorry, I hit a snag there. Try me again in a minute.";
  }
  await slackApi("chat.update", dm.botToken, { channel: dm.channel, ts: holder.ts, text: toMrkdwn(answer).slice(0, 39_000) });
  await setState(KEY, { turns: [...turns, { role: "user" as const, content: text }, { role: "assistant" as const, content: answer }].slice(-20), at: Date.now() });
  return "handled";
}
