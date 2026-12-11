import { NextResponse, after } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { adminClient } from "@/lib/supabase/admin";
import { runCalendarSync, runSync } from "@/lib/jobs/sync";
import { renewOutlookSubscriptions } from "@/lib/microsoft/subscriptions";

export const maxDuration = 300;

type Notification = { subscriptionId: string; clientState?: string; lifecycleEvent?: string };

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Microsoft Graph change notifications for Outlook mail and calendar.
 * 1. Subscription validation: echo validationToken as text/plain within 10 seconds.
 * 2. Notifications: check clientState against the account's secret, ack with 202, sync in the background.
 */
export async function POST(req: Request) {
  const validationToken = new URL(req.url).searchParams.get("validationToken");
  if (validationToken) {
    return new NextResponse(validationToken, { status: 200, headers: { "Content-Type": "text/plain" } });
  }

  const body = (await req.json().catch(() => ({}))) as { value?: Notification[] };
  const notes = body.value ?? [];
  if (!notes.length) return new NextResponse(null, { status: 202 });

  const { data: accounts } = await adminClient()
    .from("connected_accounts")
    .select("id, ms_subscriptions, ms_client_state")
    .eq("provider", "microsoft")
    .eq("status", "active");

  const toSync = new Set<string>();
  const toRenew = new Set<string>();
  const calendars = new Set<string>();
  for (const n of notes) {
    const acct = (accounts ?? []).find((a) =>
      (a.ms_subscriptions as { id: string }[]).some((s) => s.id === n.subscriptionId),
    );
    if (!acct?.ms_client_state || !n.clientState || !same(n.clientState, acct.ms_client_state)) continue;
    const sub = (acct.ms_subscriptions as { id: string; resource: string }[]).find((s) => s.id === n.subscriptionId);
    if (n.lifecycleEvent === "reauthorizationRequired" || n.lifecycleEvent === "subscriptionRemoved") toRenew.add(acct.id);
    else if (sub?.resource.endsWith("/events")) calendars.add(acct.id);
    else toSync.add(acct.id);
  }

  if (toSync.size || toRenew.size || calendars.size) {
    after(async () => {
      for (const id of toRenew) await renewOutlookSubscriptions(id).catch((e) => console.error("renew failed", e));
      if (toSync.size) await runSync({ accountIds: [...toSync], calendars: false });
      for (const id of calendars) await runCalendarSync(id, "microsoft").catch((e) => console.error("calendar sync", e));
    });
  }
  return new NextResponse(null, { status: 202 });
}
