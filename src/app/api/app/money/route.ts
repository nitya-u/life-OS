import { NextResponse } from "next/server";
import { verifyDevice } from "@/lib/widget/devices";
import { buildMoney } from "@/lib/app/money";

/** GET /api/app/money: the native app's Money tab. Auth: the paired device token. */
export async function GET(req: Request) {
  if (!(await verifyDevice(req.headers.get("authorization")))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await buildMoney(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("app money", e);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
