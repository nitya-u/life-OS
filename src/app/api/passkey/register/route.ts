import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { finishRegistration, hasPasskey, registrationOptions, vaultUnlocked } from "@/lib/passkey";

/** GET: options to add a passkey. POST: verify and store it. Adding a second passkey needs the vault unlocked first. */
export async function GET() {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if ((await hasPasskey()) && !(await vaultUnlocked())) return NextResponse.json({ error: "Unlock with your existing passkey first." }, { status: 403 });
  try {
    return NextResponse.json(await registrationOptions());
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function POST(req: Request) {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { response, label } = await req.json();
  try {
    await finishRegistration(response, typeof label === "string" ? label.slice(0, 60) : undefined);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
