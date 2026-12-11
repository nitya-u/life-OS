import { NextResponse } from "next/server";
import { verifyDevice } from "@/lib/widget/devices";
import { buildHealth } from "@/lib/app/health";

/** GET /api/app/health: the native app's Health tab. Auth: the paired device token. */
export async function GET(req: Request) {
  if (!(await verifyDevice(req.headers.get("authorization")))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await buildHealth(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("app health", e);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
