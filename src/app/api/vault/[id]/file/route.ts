import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { vaultUnlocked } from "@/lib/passkey";
import { readVaultFile } from "@/lib/vault/vault";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!(await vaultUnlocked())) return NextResponse.json({ error: "locked" }, { status: 423 });
  const { id } = await ctx.params;
  try {
    const f = await readVaultFile(id, "app");
    return new Response(new Uint8Array(f.bytes), {
      headers: { "Content-Type": f.mime, "Content-Disposition": `inline; filename="${encodeURIComponent(f.name)}"`, "Cache-Control": "no-store" },
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 404 });
  }
}
