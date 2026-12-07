import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { authenticationOptions, finishAuthentication, hasPasskey, lockVault } from "@/lib/passkey";

/** GET: challenge (or {setup: true} when no passkey exists). POST: verify Face ID and unlock for 5 minutes. DELETE: lock now. */
export async function GET() {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!(await hasPasskey())) return NextResponse.json({ setup: true });
  try {
    return NextResponse.json(await authenticationOptions());
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function POST(req: Request) {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { response } = await req.json();
  try {
    await finishAuthentication(response);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function DELETE() {
  await lockVault();
  return NextResponse.json({ ok: true });
}
