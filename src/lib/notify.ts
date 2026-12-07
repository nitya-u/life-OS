import "server-only";
import { sendPush } from "./health/push";
import { slackToNitya } from "./slack/slack";

/**
 * Tells Nitya something: a phone notification (Web Push) and a Slack DM from Martha.
 * Either channel may be unavailable; neither failing stops the other.
 */
export async function notifyNitya(msg: { title: string; body: string; url?: string; tag?: string }, opts: { slack?: boolean; push?: boolean } = {}) {
  const [push, slack] = await Promise.all([
    opts.push === false ? null : sendPush(msg).catch((e) => (console.error("notify push failed", String(e)), null)),
    opts.slack === false ? false : slackToNitya(`*${msg.title}*\n${msg.body}`).catch((e) => (console.error("notify slack failed", String(e)), false)),
  ]);
  return { push, slack };
}
