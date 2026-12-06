import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { sendOutbound } from "@/lib/outbound/send";

export const maxDuration = 60;

/** GET: show a draft. POST {action: "send" | "discard", body?}: Nitya's one-tap approval. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const { data } = await adminClient().from("outbound_messages").select("id, channel, to_label, body, status, error, created_at, sent_at").eq("id", id).maybeSingle();
  if (!data) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json(data);
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const { action, body } = (await req.json().catch(() => ({}))) as { action?: string; body?: string };
  const db = adminClient();
  if (action === "discard") {
    await db.from("outbound_messages").update({ status: "discarded" }).eq("id", id).neq("status", "sent");
    return NextResponse.json({ status: "discarded" });
  }
  if (action !== "send") return NextResponse.json({ error: "action must be send or discard" }, { status: 400 });
  if (typeof body === "string" && body.trim()) await db.from("outbound_messages").update({ body: body.trim(), status: "approved" }).eq("id", id).neq("status", "sent");
  else await db.from("outbound_messages").update({ status: "approved" }).eq("id", id).neq("status", "sent");
  try {
    return NextResponse.json(await sendOutbound(id));
  } catch (e) {
    return NextResponse.json({ status: "failed", error: (e as Error).message }, { status: 502 });
  }
}
