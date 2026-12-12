import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyDevice } from "@/lib/widget/devices";
import { adminClient } from "@/lib/supabase/admin";
import { calendarItems, workHours } from "@/lib/life/calendar-items";
import { insightFor, moveItem } from "@/lib/life/calendar-ops";
import { addDays, ymdIST } from "@/lib/life/format";

type DB = Parameters<typeof calendarItems>[0];
const unauthorized = () => NextResponse.json({ error: "unauthorized" }, { status: 401 });
const Kind = z.enum(["event", "block", "task"]);

/**
 * The native calendar day view (12 Dec).
 * GET ?day=YYYY-MM-DD → that IST day's items (all calendars + Martha's blocks) and work hours.
 * GET ?kind=event&id=… → what's behind one entry (who's coming, recent mail, last notes).
 */
export async function GET(req: Request) {
  if (!(await verifyDevice(req.headers.get("authorization")))) return unauthorized();
  const q = new URL(req.url).searchParams;
  const id = q.get("id");
  if (id) {
    const kind = Kind.safeParse(q.get("kind"));
    if (!kind.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
    return NextResponse.json({ insight: await insightFor(kind.data, id) }, { headers: { "Cache-Control": "no-store" } });
  }
  const day = /^\d{4}-\d{2}-\d{2}$/.test(q.get("day") ?? "") ? q.get("day")! : ymdIST();
  const d = adminClient() as unknown as DB;
  const [items, hours] = await Promise.all([calendarItems(d, day, addDays(day, 1)), workHours(d)]);
  return NextResponse.json({ day, items, workStart: hours.start, workEnd: hours.end }, { headers: { "Cache-Control": "no-store" } });
}

const Move = z.object({ kind: Kind, id: z.string().min(1), starts_at: z.string(), ends_at: z.string() });

/** POST {kind, id, starts_at, ends_at}: move it, the same as dragging on the web grid. */
export async function POST(req: Request) {
  if (!(await verifyDevice(req.headers.get("authorization")))) return unauthorized();
  const b = Move.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  return NextResponse.json(await moveItem(b.data));
}
