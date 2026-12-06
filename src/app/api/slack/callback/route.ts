import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { verifyConnectorState } from "@/lib/connectors/store";
import { env } from "@/lib/env";
import { completeSlack } from "@/lib/slack/slack";

export const maxDuration = 60;

export async function GET(req: Request) {
  if (!(await currentOwner())) return NextResponse.redirect(new URL("/login", req.url));
  const url = new URL(req.url);
  try {
    verifyConnectorState(url.searchParams.get("state") ?? "", "slack", env.tokenEncryptionKey());
    const code = url.searchParams.get("code");
    if (!code) throw new Error(url.searchParams.get("error") ?? "No code");
    await completeSlack(code);
    return NextResponse.redirect(new URL("/settings?connected=slack", req.url));
  } catch (e) {
    return NextResponse.redirect(new URL(`/settings?error=${encodeURIComponent(String((e as Error).message).slice(0, 120))}`, req.url));
  }
}
