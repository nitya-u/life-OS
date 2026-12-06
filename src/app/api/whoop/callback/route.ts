import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { verifyConnectorState } from "@/lib/connectors/store";
import { env } from "@/lib/env";
import { completeWhoop, syncWhoop } from "@/lib/whoop/whoop";

export const maxDuration = 60;

export async function GET(req: Request) {
  if (!(await currentOwner())) return NextResponse.redirect(new URL("/login", req.url));
  const url = new URL(req.url);
  try {
    verifyConnectorState(url.searchParams.get("state") ?? "", "whoop", env.tokenEncryptionKey());
    const code = url.searchParams.get("code");
    if (!code) throw new Error(url.searchParams.get("error_description") ?? "No code");
    await completeWhoop(code);
    await syncWhoop(30).catch(() => undefined);
    return NextResponse.redirect(new URL("/settings?connected=whoop", req.url));
  } catch (e) {
    return NextResponse.redirect(new URL(`/settings?error=${encodeURIComponent(String((e as Error).message).slice(0, 120))}`, req.url));
  }
}
