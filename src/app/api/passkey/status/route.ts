import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { vaultUnlocked } from "@/lib/passkey";

export async function GET() {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ unlocked: await vaultUnlocked() }, { headers: { "Cache-Control": "no-store" } });
}
