import { NextResponse } from "next/server";
import { verifyDevice } from "@/lib/widget/devices";
import { buildSnapshot } from "@/lib/widget/snapshot";

/** GET /api/widget — the iPhone widgets' feed. Auth: `Authorization: Bearer <device token>` from Settings → iPhone app. */
export async function GET(req: Request) {
  if (!(await verifyDevice(req.headers.get("authorization")))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json(await buildSnapshot(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("widget snapshot", e);
    return NextResponse.json({ error: "snapshot failed" }, { status: 500 });
  }
}
