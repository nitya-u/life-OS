import "server-only";
import { randomBytes } from "node:crypto";
import { adminClient } from "../supabase/admin";
import { env } from "../env";
import { graph, GraphError, mailboxRoot } from "./graph";

type Sub = { id: string; resource: string; expirationDateTime: string };
// Outlook message subscriptions without resource data last up to 10,080 minutes; renew daily with margin.
const LIFETIME_MS = 3 * 86_400_000;

/** Creates or renews Graph push subscriptions for new mail in Inbox and Sent Items. */
export async function renewOutlookSubscriptions(accountId: string) {
  const db = adminClient();
  const { data: acct } = await db
    .from("connected_accounts")
    .select("id, external_account_id, mailbox_type, ms_subscriptions, ms_client_state")
    .eq("id", accountId)
    .single();
  if (!acct) throw new Error(`Unknown account ${accountId}`);
  const clientState = acct.ms_client_state ?? randomBytes(24).toString("base64url");
  const expirationDateTime = new Date(Date.now() + LIFETIME_MS).toISOString();
  const root = mailboxRoot(acct).replace(/^\//, "");
  const wanted = [`${root}/mailFolders('inbox')/messages`, `${root}/mailFolders('sentitems')/messages`];
  // Calendar push (11 Dec) for the personal mailbox only: shared inboxes have no calendar Haven reads.
  if (acct.mailbox_type !== "shared") wanted.push(`${root}/events`);

  const result: Sub[] = [];
  for (const resource of wanted) {
    const isCalendar = resource.endsWith("/events");
    const existing = (acct.ms_subscriptions as Sub[]).find((s) => s.resource === resource);
    if (existing) {
      try {
        const renewed = await graph<Sub>(accountId, `/subscriptions/${existing.id}`, { method: "PATCH", body: { expirationDateTime } });
        result.push({ ...renewed, resource }); // keep our own spelling of the resource for matching
        continue;
      } catch (err) {
        if (!(err instanceof GraphError && err.status === 404)) throw err; // lapsed: create a new one
      }
    }
    let created: Sub;
    try {
      created = await graph<Sub>(accountId, "/subscriptions", {
        method: "POST",
        body: {
          changeType: isCalendar ? "created,updated,deleted" : "created",
          notificationUrl: `${env.appBaseUrl()}/api/webhooks/outlook`,
          lifecycleNotificationUrl: `${env.appBaseUrl()}/api/webhooks/outlook`,
          resource,
          expirationDateTime,
          clientState,
        },
      });
    } catch (err) {
      // Mail push matters most: a refused calendar subscription leaves the 15-minute calendar sync in charge.
      if (isCalendar) {
        console.error("outlook calendar subscription", err);
        continue;
      }
      throw err;
    }
    result.push({ ...created, resource });
  }
  await db
    .from("connected_accounts")
    .update({
      ms_client_state: clientState,
      ms_subscriptions: result.map((s) => ({ id: s.id, resource: s.resource, expirationDateTime: s.expirationDateTime })),
    })
    .eq("id", accountId);
  return result.length;
}
