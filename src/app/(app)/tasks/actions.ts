"use server";
import { revalidatePath } from "next/cache";
import { currentOwner } from "@/lib/supabase/server";
import { reopenReply, settleOwedReplies, settleThreadByHand } from "@/lib/life/replies";
import { pullTasks, pushTasks } from "@/lib/clickup/sync";
import { env } from "@/lib/env";

async function owner() {
  if (!(await currentOwner())) throw new Error("Not signed in");
}
const done = () => {
  revalidatePath("/tasks");
  revalidatePath("/", "layout");
};

export async function markReplied(threadId: string) {
  await owner();
  await settleThreadByHand(threadId, "replied");
  done();
}

export async function noReplyNeeded(threadId: string) {
  await owner();
  await settleThreadByHand(threadId, "no_reply");
  done();
}

export async function putBackReply(threadId: string) {
  await owner();
  await reopenReply(threadId);
  done();
}

/** "Check again now": re-reads ClickUp and every account's sent mail and Slack instead of waiting for the next sync. */
export async function refreshTasks() {
  await owner();
  await Promise.allSettled([
    settleOwedReplies(),
    env.clickupToken() ? pushTasks().then(() => pullTasks()) : Promise.resolve(0),
  ]);
  done();
}
