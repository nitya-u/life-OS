import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { connectionStatus } from "@/lib/connections/status";

export async function GET() {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(await connectionStatus(), { headers: { "Cache-Control": "no-store" } });
}
