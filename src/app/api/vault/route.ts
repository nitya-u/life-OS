import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { listVault, saveVaultItem, storeVaultFile, VAULT_KINDS, type VaultKind } from "@/lib/vault/vault";

/** GET: list (no numbers). POST multipart: kind, title, holder?, number?, details?, issued_on?, expires_on?, file? */
export async function GET(req: Request) {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(await listVault(new URL(req.url).searchParams.get("q") ?? undefined));
}

export async function POST(req: Request) {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const form = await req.formData();
  const s = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" && v.trim() ? v.trim() : null;
  };
  const kind = (s("kind") ?? "other") as VaultKind;
  if (!VAULT_KINDS.includes(kind)) return NextResponse.json({ error: "unknown kind" }, { status: 400 });
  const title = s("title");
  if (!title) return NextResponse.json({ error: "title required" }, { status: 400 });
  try {
    const file = form.get("file");
    const file_path = file instanceof File && file.size ? await storeVaultFile(file) : null;
    const item = await saveVaultItem({ kind, title, holder: s("holder"), number: s("number"), details: s("details"), issued_on: s("issued_on"), expires_on: s("expires_on"), file_path }, "app");
    return NextResponse.json(item);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
