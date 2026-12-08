import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { myAddresses, sendOutbound } from "@/lib/outbound/send";
import { editRecipients, normEmail, recipientsLabel } from "@/lib/outbound/recipients";

export const maxDuration = 60;

/** GET: show a draft. POST {action: "send" | "discard", body?, to?, cc?}: Nitya's one-tap approval, with his edits. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const { data } = await adminClient().from("outbound_messages").select("id, channel, to_label, to_emails, cc_emails, body, status, error, created_at, sent_at").eq("id", id).maybeSingle();
  if (!data) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json(data);
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const { action, body, to, cc } = (await req.json().catch(() => ({}))) as { action?: string; body?: string; to?: unknown; cc?: unknown };
  const db = adminClient();
  if (action === "discard") {
    await db.from("outbound_messages").update({ status: "discarded" }).eq("id", id).neq("status", "sent");
    return NextResponse.json({ status: "discarded" });
  }
  if (action !== "send") return NextResponse.json({ error: "action must be send or discard" }, { status: 400 });
  if (Array.isArray(to)) {
    // The recipient list Nitya left on the card is exactly who it goes to.
    const list = (v: unknown) => (Array.isArray(v) ? v.map((x) => normEmail(String(x))).filter((x): x is string => !!x) : []);
    const r = editRecipients({ to: list(to), cc: list(cc) }, {}, await myAddresses());
    if (!r.to.length) return NextResponse.json({ status: "failed", error: "Add at least one person to send to." }, { status: 400 });
    await db.from("outbound_messages").update({ to_emails: r.to, cc_emails: r.cc, target: r.to[0], to_label: recipientsLabel(r) }).eq("id", id).eq("channel", "email").neq("status", "sent");
  }
  if (typeof body === "string" && body.trim()) await db.from("outbound_messages").update({ body: body.trim(), status: "approved" }).eq("id", id).neq("status", "sent");
  else await db.from("outbound_messages").update({ status: "approved" }).eq("id", id).neq("status", "sent");
  try {
    return NextResponse.json(await sendOutbound(id));
  } catch (e) {
    return NextResponse.json({ status: "failed", error: (e as Error).message }, { status: 502 });
  }
}
