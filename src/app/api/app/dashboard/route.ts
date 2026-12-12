import { NextResponse } from "next/server";
import { verifyDevice } from "@/lib/widget/devices";
import { buildDashboard } from "@/lib/app/dashboard";

/** GET /api/app/dashboard: the native app's Dashboard tab. Auth: the paired device token. */
export async function GET(req: Request) {
  if (!(await verifyDevice(req.headers.get("authorization")))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await buildDashboard(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("app dashboard", e);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
