import { NextResponse } from "next/server";
import { verifyDevice } from "@/lib/widget/devices";
import { buildWork } from "@/lib/app/work";

/** GET /api/app/work: the native app's Work tab. Auth: the paired device token. */
export async function GET(req: Request) {
  if (!(await verifyDevice(req.headers.get("authorization")))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await buildWork(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("app work", e);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
