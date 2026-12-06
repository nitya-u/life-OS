import { NextResponse, after } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { verifyState } from "@/lib/google/oauth";
import { completeMsConnection } from "@/lib/microsoft/oauth";
import { renewOutlookSubscriptions } from "@/lib/microsoft/subscriptions";
import { runSync } from "@/lib/jobs/sync";

export const maxDuration = 300;

export async function GET(req: Request) {
  if (!(await currentOwner())) return NextResponse.redirect(new URL("/login", req.url));
  const url = new URL(req.url);
  const back = new URL("/settings", req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) {
    back.searchParams.set("error", url.searchParams.get("error_description") ?? "Microsoft sign-in was cancelled");
    return NextResponse.redirect(back);
  }
  try {
    const { businessId } = verifyState(state);
    const accountId = await completeMsConnection(code, businessId);
    after(async () => {
      await renewOutlookSubscriptions(accountId).catch((e) => console.error("subscribe failed", e));
      await runSync({ accountIds: [accountId] });
    });
    back.searchParams.set("connected", "1");
  } catch (err) {
    back.searchParams.set("error", String((err as Error).message ?? err));
  }
  return NextResponse.redirect(back);
}
