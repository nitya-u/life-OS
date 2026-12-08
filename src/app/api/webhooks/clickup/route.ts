import { NextResponse } from "next/server";
import { firstDelivery, hmacHex, safeEqual } from "@/lib/connectors/store";
import { pullLatestComment, pullTask, webhookSecret } from "@/lib/clickup/sync";
import { spaceWebhookSecrets } from "@/lib/clickup/team";

export const maxDuration = 60;

/**
 * ClickUp task events for "Nitya's Tasks" and for the spaces holding teammates' lists (tasks he handed off).
 * Each webhook has its own secret (X-Signature, hex HMAC-SHA256); any of them may sign.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  const secrets = [await webhookSecret(), ...(await spaceWebhookSecrets().catch(() => []))].filter((x): x is string => !!x);
  const sig = req.headers.get("x-signature") ?? "";
  if (!secrets.some((secret) => safeEqual(sig, hmacHex(secret, raw)))) return NextResponse.json({ error: "bad signature" }, { status: 401 });

  const body = JSON.parse(raw) as { event: string; task_id?: string; history_items?: { id: string }[]; webhook_id: string };
  const eventId = `${body.webhook_id}:${body.event}:${body.task_id}:${body.history_items?.map((h) => h.id).join(",") ?? Date.now()}`;
  if (!(await firstDelivery("clickup", eventId))) return NextResponse.json({ ok: true, duplicate: true });
  if (body.task_id) await pullTask(body.task_id, body.event === "taskDeleted");
  if (body.task_id && (body.event === "taskCommentPosted" || body.event === "taskCommentUpdated")) await pullLatestComment(body.task_id).catch((e) => console.error("clickup comment", e));
  return NextResponse.json({ ok: true });
}
