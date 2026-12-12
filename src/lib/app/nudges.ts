import "server-only";
import { adminClient } from "../supabase/admin";
import { healthDays, moneyMonth, myOpenTasks } from "../life/data";
import { byHorizon } from "../life/horizon";
import { ymdIST } from "../life/format";
import { sendApns } from "./apns";

type DB = Parameters<typeof healthDays>[0];

/**
 * Morning notifications you can act on from the lock screen (12 Dec): each bill due today or overdue
 * gets a "Paid" button, and the top tasks for today get "Done" and "Tomorrow". iPhone app only.
 */
export async function morningActionPushes() {
  const d = adminClient() as unknown as DB;
  const today = ymdIST();
  const [cash, open] = await Promise.all([moneyMonth(d), myOpenTasks(d)]);
  const bills = cash.checklist.filter((r) => !r.paid && r.personal && r.due && r.due <= today).slice(0, 3);
  const tasks = byHorizon(open).today.slice(0, 3);
  let sent = 0;
  for (const b of bills) {
    const inr = `₹${Number(b.amount).toLocaleString("en-IN")}`;
    const r = await sendApns({
      title: b.due! < today ? `Overdue: ${b.name}` : `Due today: ${b.name}`,
      body: `${inr}${b.account ? ` from ${b.account}` : ""}. Long-press to mark it paid.`,
      url: "/money",
      tag: `bill-${b.id}`,
      category: "bill",
      data: { bill_id: b.id },
      urgent: b.due! < today,
    }).catch(() => ({ sent: 0 }));
    sent += r.sent;
  }
  for (const t of tasks) {
    const r = await sendApns({
      title: "On your plate today",
      body: `${t.title}${t.business ? ` (${t.business.name})` : ""}`,
      url: "/tasks",
      tag: `task-${t.id}`,
      category: "task",
      data: { task_id: t.id },
    }).catch(() => ({ sent: 0 }));
    sent += r.sent;
  }
  return { bills: bills.length, tasks: tasks.length, sent };
}

/** A draft Martha wrote while Nitya wasn't chatting (e.g. from something he shared): approve it from the notification. */
export async function draftReadyPush(id: string, to: string, body: string) {
  return sendApns({
    title: `Draft ready for ${to}`,
    body: body.replace(/\s+/g, " ").slice(0, 200),
    url: `/?approve=${id}`,
    tag: `draft-${id}`,
    category: "draft",
    data: { draft_id: id },
  }).catch(() => ({ sent: 0 }));
}
