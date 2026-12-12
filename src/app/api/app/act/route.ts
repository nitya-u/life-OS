import { NextResponse, after } from "next/server";
import { revalidatePath } from "next/cache";
import { verifyDevice } from "@/lib/widget/devices";
import { adminClient } from "@/lib/supabase/admin";
import { delegateTaskTo, dismissTask, type DismissKind } from "@/lib/life/delegate";
import { settleThreadByHand } from "@/lib/life/replies";
import { pushTaskNow } from "@/lib/clickup/sync";
import { markFixedPaid, undoFixedPaid } from "@/lib/money/book";
import { answerPartnerRequest } from "@/lib/life/partner";
import { sendOutbound } from "@/lib/outbound/send";
import { sendRefresh } from "@/lib/app/apns";
import { istInstant, ymdIST } from "@/lib/life/format";

type Body = {
  kind: "task" | "reply" | "suggestion" | "water" | "bill" | "request" | "draft";
  id: string;
  action: string;
  personId?: string;
  brief?: string;
  clear?: DismissKind;
  why?: string;
  ml?: number;
  response?: string;
};

const UUID = /^[0-9a-f-]{36}$/i;

/**
 * POST /api/app/act: one tap from the native Work tab. Same effects as the buttons on the Tasks page,
 * and ClickUp hears about it within seconds.
 */
export async function POST(req: Request) {
  if (!(await verifyDevice(req.headers.get("authorization")))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = (await req.json().catch(() => null)) as Body | null;
  if (!b || (b.kind !== "water" && !UUID.test(b.id ?? ""))) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const db = adminClient();
  const now = new Date().toISOString();
  const toClickUp = () => after(() => pushTaskNow(b.id));
  let note = "";

  try {
    if (b.kind === "task") {
      switch (b.action) {
        case "done":
          await db.from("tasks").update({ status: "done", completed_at: now, closed_by: "me" }).eq("id", b.id);
          toClickUp();
          break;
        case "accept":
          await db.from("tasks").update({ status: "todo", owner: "me" }).eq("id", b.id);
          toClickUp();
          break;
        case "tomorrow": {
          const tomorrow = new Date(Date.now() + 86_400_000 + 5.5 * 3_600_000).toISOString().slice(0, 10);
          const { data } = await db.from("tasks").select("horizon").eq("id", b.id).maybeSingle();
          await db
            .from("tasks")
            .update({ due_at: new Date(`${tomorrow}T18:00:00+05:30`).toISOString(), ...(data?.horizon === "today" ? { horizon: null, horizon_set_at: now } : {}) })
            .eq("id", b.id);
          break;
        }
        case "today":
          await db.from("tasks").update({ horizon: "today", horizon_set_at: now, blocked_on: null }).eq("id", b.id);
          break;
        case "handoff":
          if (!UUID.test(b.personId ?? "")) return NextResponse.json({ error: "who?" }, { status: 400 });
          note = (await delegateTaskTo(b.id, b.personId!, b.brief?.slice(0, 2000) ?? null)).trim();
          break;
        case "takeback":
          await db.from("tasks").update({ owner: "me", status: "todo", assignee_id: null }).eq("id", b.id);
          toClickUp();
          break;
        case "clear":
          if (!b.clear || !["delete", "not_mine", "not_task", "closed"].includes(b.clear)) return NextResponse.json({ error: "how?" }, { status: 400 });
          await dismissTask(b.id, b.clear, b.why?.slice(0, 1000) ?? null);
          toClickUp();
          break;
        default:
          return NextResponse.json({ error: "unknown action" }, { status: 400 });
      }
    } else if (b.kind === "reply") {
      if (b.action !== "replied" && b.action !== "no_reply") return NextResponse.json({ error: "unknown action" }, { status: 400 });
      await settleThreadByHand(b.id, b.action);
    } else if (b.kind === "suggestion") {
      const { data: s } = await db.from("delegation_suggestions").select("task_id, person_id").eq("id", b.id).maybeSingle();
      if (!s) return NextResponse.json({ error: "gone" }, { status: 404 });
      if (b.action === "accept") note = (await delegateTaskTo(s.task_id, s.person_id)).trim();
      else await db.from("delegation_suggestions").update({ status: "dismissed", decided_at: now }).eq("id", b.id);
    } else if (b.kind === "water") {
      // A glass from the Health tab or a widget; "undo" takes back today's last one.
      if (b.action === "add") {
        const ml = Math.round(Number(b.ml ?? 250));
        if (!(ml > 0 && ml <= 3000)) return NextResponse.json({ error: "how much?" }, { status: 400 });
        await db.from("water_log").insert({ ml, source: "app" });
      } else if (b.action === "undo") {
        const { data } = await db.from("water_log").select("id").gte("drank_at", istInstant(ymdIST(), "00:00")).order("drank_at", { ascending: false }).limit(1).maybeSingle();
        if (data) await db.from("water_log").delete().eq("id", data.id);
      } else return NextResponse.json({ error: "unknown action" }, { status: 400 });
    } else if (b.kind === "bill") {
      // id: the fixed cost for "paid" (full amount, today, its usual account); the payment for "unpaid".
      if (b.action === "paid") await markFixedPaid(db, b.id, { source: "manual" });
      else if (b.action === "unpaid") await undoFixedPaid(db, b.id);
      else return NextResponse.json({ error: "unknown action" }, { status: 400 });
    } else if (b.kind === "request") {
      // One of Aishu's requests: "accepted" (on it), "done" or "declined", with an optional reply.
      if (!["accepted", "done", "declined"].includes(b.action)) return NextResponse.json({ error: "unknown action" }, { status: 400 });
      await answerPartnerRequest(db, b.id, b.action as "accepted" | "done" | "declined", b.response?.trim().slice(0, 1000) || null);
    } else if (b.kind === "draft") {
      // "Approve and send" on a draft notification: his own tap, same as Send in Haven.
      if (b.action === "send") note = (await sendOutbound(b.id)).detail;
      else if (b.action === "discard") await db.from("outbound_messages").update({ status: "discarded" }).eq("id", b.id).neq("status", "sent");
      else return NextResponse.json({ error: "unknown action" }, { status: 400 });
    } else return NextResponse.json({ error: "bad request" }, { status: 400 });
  } catch (e) {
    console.error("app act", b.kind, b.action, e);
    return NextResponse.json({ error: String((e as Error).message ?? e).slice(0, 200) }, { status: 500 });
  }
  revalidatePath("/", "layout");
  // Widgets on his other devices (iPad, Mac) catch up straight away.
  after(() => sendRefresh().then(() => undefined).catch(() => undefined));
  return NextResponse.json({ ok: true, note });
}
