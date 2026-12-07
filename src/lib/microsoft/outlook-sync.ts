import "server-only";
import { adminClient } from "../supabase/admin";
import { storeConversation, type CaptureAccount } from "../capture/store";
import { graph, GraphError, mailboxRoot } from "./graph";
import { parseGraphMessage, type GraphMessage } from "./outlook-parse";

type MsAccount = CaptureAccount & {
  mailbox_type: "user" | "shared";
  ms_delta: Record<string, string>;
};

const FOLDERS = ["inbox", "sentitems"] as const;
const BACKFILL_DAYS = 7; // last week only (Nitya, 7 Dec)
const MAX_CONVERSATIONS_PER_RUN = 60;
const SELECT =
  "id,conversationId,subject,from,toRecipients,ccRecipients,receivedDateTime,sentDateTime,bodyPreview,uniqueBody,body,internetMessageHeaders,categories,isDraft";

type DeltaPage = { value: { id: string; conversationId?: string; "@removed"?: unknown }[]; "@odata.nextLink"?: string; "@odata.deltaLink"?: string };

/** Message ids changed in one folder since the stored delta link (or in the backfill window on first run). */
async function folderChanges(account: MsAccount, folder: string) {
  const root = mailboxRoot(account);
  let url: string | undefined =
    account.ms_delta[folder] ??
    `${root}/mailFolders/${folder}/messages/delta?$select=id,conversationId&$filter=receivedDateTime+ge+${new Date(
      Date.now() - BACKFILL_DAYS * 86_400_000,
    ).toISOString()}`;
  const ids: { id: string; conversationId?: string }[] = [];
  let deltaLink: string | undefined;
  try {
    while (url) {
      const page: DeltaPage = await graph<DeltaPage>(account.id, url, { headers: { Prefer: "odata.maxpagesize=100" } });
      for (const m of page.value) if (!m["@removed"]) ids.push(m);
      url = page["@odata.nextLink"];
      deltaLink = page["@odata.deltaLink"] ?? deltaLink;
    }
  } catch (err) {
    // An expired delta token: start this folder over from the backfill window.
    if (err instanceof GraphError && (err.status === 410 || err.code === "SyncStateNotFound") && account.ms_delta[folder]) {
      delete account.ms_delta[folder];
      return folderChanges(account, folder);
    }
    throw err;
  }
  return { ids, deltaLink };
}

export async function syncOutlookAccount(accountId: string) {
  const db = adminClient();
  const { data, error } = await db
    .from("connected_accounts")
    .select("id, external_account_id, business_id, send_as, mailbox_type, ms_delta")
    .eq("id", accountId)
    .single();
  if (error) throw error;
  const account = data as MsAccount;
  const root = mailboxRoot(account);

  try {
    const changed: { id: string; conversationId?: string }[] = [];
    const nextDelta: Record<string, string> = { ...account.ms_delta };
    for (const folder of FOLDERS) {
      const { ids, deltaLink } = await folderChanges(account, folder);
      changed.push(...ids);
      if (deltaLink) nextDelta[folder] = deltaLink;
    }

    // Group by conversation and fetch each new message in full (uniqueBody isn't available in delta).
    const byConversation = new Map<string, string[]>();
    for (const m of changed) {
      const key = m.conversationId ?? m.id;
      byConversation.set(key, [...(byConversation.get(key) ?? []), m.id]);
    }
    const conversations = [...byConversation.entries()].slice(0, MAX_CONVERSATIONS_PER_RUN);
    const overflow = byConversation.size > conversations.length;

    let newMessages = 0;
    for (const [conversationId, ids] of conversations) {
      const messages: GraphMessage[] = [];
      for (const id of [...new Set(ids)]) {
        try {
          const m = await graph<GraphMessage>(account.id, `${root}/messages/${encodeURIComponent(id)}?$select=${SELECT}`, {
            headers: { Prefer: 'outlook.body-content-type="text"' },
          });
          if (!m.isDraft) messages.push(m);
        } catch (err) {
          if (err instanceof GraphError && err.status === 404) continue; // deleted since
          throw err;
        }
      }
      newMessages += await storeConversation(account, "outlook", conversationId, messages.map(parseGraphMessage));
    }

    await db
      .from("connected_accounts")
      .update({
        // On overflow keep the old links so the remainder is picked up next run.
        ms_delta: overflow ? account.ms_delta : nextDelta,
        last_synced_at: new Date().toISOString(),
        last_error: null,
        status: "active",
      })
      .eq("id", accountId);
    return { accountId, conversations: conversations.length, newMessages };
  } catch (err) {
    const msg = String((err as Error).message ?? err).slice(0, 500);
    await db
      .from("connected_accounts")
      .update({ last_error: msg, status: /invalid_grant|AADSTS700082|AADSTS50173/.test(msg) ? "needs_reauth" : "active" })
      .eq("id", accountId);
    throw err;
  }
}
