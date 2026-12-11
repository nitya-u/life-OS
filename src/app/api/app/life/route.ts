import { NextResponse } from "next/server";
import { verifyDevice } from "@/lib/widget/devices";
import { buildLife } from "@/lib/app/life";

/** GET /api/app/life: the native app's Life tab. Auth: the paired device token. */
export async function GET(req: Request) {
  if (!(await verifyDevice(req.headers.get("authorization")))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await buildLife(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("app life", e);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
