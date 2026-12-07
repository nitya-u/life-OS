import "server-only";
import { logRun } from "./sync";
import { runClickUp } from "../clickup/sync";
import { runMeetingNotes } from "../meetings/gemini";
import { runWhoop } from "../whoop/whoop";
import { runNotion } from "../notion/sync";
import { runSlack } from "../slack/slack";
import { extractPending } from "../brain/extract";
import { embedPending } from "../search-index";
import { getState, setState } from "../connectors/store";

/**
 * Every 10 minutes (pg_cron). Each connector skips itself until it is set up, and keeps its
 * own pace (Whoop hourly, Slack people daily). Webhooks handle the real-time part.
 * Order matters: meeting notes create messages that extraction turns into tasks, then
 * ClickUp files those tasks in Nitya's Tasks, then Notion gets the knowledge-base copies.
 */
export async function runConnectors() {
  // One run at a time: two overlapping runs would file the same new task in ClickUp twice.
  const lock = await getState<{ at: number }>("connectors.lock");
  if (lock && Date.now() - lock.at < 290_000) return { skipped: "another run is in progress" };
  await setState("connectors.lock", { at: Date.now() });
  try {
    return await runAll();
  } finally {
    await setState("connectors.lock", { at: 0 });
  }
}

async function runAll() {
  const meetings = await logRun("gemini-notes", null, () => runMeetingNotes());
  const whoop = await logRun("whoop", null, () => runWhoop());
  const slack = await logRun("slack", null, () => runSlack());
  const extraction = await logRun("extract", null, () => extractPending());
  const clickup = await logRun("clickup", null, () => runClickUp());
  const notion = await logRun("notion", null, () => runNotion());
  const embedded = await logRun("embed", null, () => embedPending());
  return { meetings, whoop, slack, extraction, clickup, notion, embedded };
}
