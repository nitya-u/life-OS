import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { vaultUnlocked } from "@/lib/passkey";
import { deleteVaultItem, revealVaultItem } from "@/lib/vault/vault";

/** GET reveals the number (logged). The app should ask for Face ID / passkey before calling this. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!(await vaultUnlocked())) return NextResponse.json({ error: "locked" }, { status: 423 });
  const { id } = await ctx.params;
  try {
    return NextResponse.json(await revealVaultItem(id, "app"), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 404 });
  }
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!(await vaultUnlocked())) return NextResponse.json({ error: "locked" }, { status: 423 });
  const { id } = await ctx.params;
  await deleteVaultItem(id, "app");
  return NextResponse.json({ ok: true });
}
