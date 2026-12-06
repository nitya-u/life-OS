import { NextResponse, after } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { completeConnection, verifyState } from "@/lib/google/oauth";
import { renewGmailWatch } from "@/lib/google/gmail-sync";
import { runSync } from "@/lib/jobs/sync";

export const maxDuration = 300;

export async function GET(req: Request) {
  if (!(await currentOwner())) return NextResponse.redirect(new URL("/login", req.url));
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const back = new URL("/settings", req.url);
  if (!code || !state) {
    back.searchParams.set("error", url.searchParams.get("error") ?? "Google sign-in was cancelled");
    return NextResponse.redirect(back);
  }
  try {
    const { businessId } = verifyState(state);
    const accountId = await completeConnection(code, businessId);
    // First backfill + push setup happen after the redirect, so the page returns quickly.
    after(async () => {
      await renewGmailWatch(accountId).catch((e) => console.error("watch failed", e));
      await runSync({ accountIds: [accountId] });
    });
    back.searchParams.set("connected", "1");
  } catch (err) {
    back.searchParams.set("error", String((err as Error).message ?? err));
  }
  return NextResponse.redirect(back);
}
