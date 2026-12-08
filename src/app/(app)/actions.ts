"use server";
import { delegateTaskTo } from "@/lib/life/delegate";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { renewOutlookSubscriptions } from "@/lib/microsoft/subscriptions";
import { runSync } from "@/lib/jobs/sync";
import { serverClient, currentOwner } from "@/lib/supabase/server";
import { pushTaskNow } from "@/lib/clickup/sync";

/** ClickUp hears about a close/reopen within seconds, not at the next 10-minute sync. */
const toClickUp = (id: string) => after(() => pushTaskNow(id));

async function db() {
  if (!(await currentOwner())) throw new Error("Not signed in");
  return serverClient();
}

export async function acceptTask(id: string) {
  await (await db()).from("tasks").update({ status: "todo", owner: "me" }).eq("id", id);
  toClickUp(id);
  revalidatePath("/", "layout");
}

export async function delegateTask(id: string, personId: string) {
  await db();
  await delegateTaskTo(id, personId);
  revalidatePath("/", "layout");
}

export async function dismissTask(id: string) {
  await (await db()).from("tasks").update({ status: "dropped" }).eq("id", id);
  toClickUp(id);
  revalidatePath("/", "layout");
}

export async function completeTask(id: string) {
  await (await db()).from("tasks").update({ status: "done", completed_at: new Date().toISOString(), closed_by: "me" }).eq("id", id);
  toClickUp(id);
  revalidatePath("/", "layout");
}

export async function addBusiness(form: FormData) {
  const name = String(form.get("name") ?? "").trim();
  if (!name) return;
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const domains = String(form.get("domains") ?? "")
    .split(/[\s,]+/)
    .map((d) => d.trim().toLowerCase().replace(/^@/, ""))
    .filter(Boolean);
  await (await db()).from("businesses").insert({ name, slug, domains, description: String(form.get("description") ?? "") || null });
  revalidatePath("/settings");
}

export async function addPerson(form: FormData) {
  const name = String(form.get("name") ?? "").trim();
  if (!name) return;
  await (await db()).from("people").insert({
    name,
    emails: String(form.get("email") ?? "").split(/[\s,]+/).filter(Boolean).map((e) => e.toLowerCase()),
    role: String(form.get("role") ?? "") || null,
    strengths: String(form.get("strengths") ?? "") || null,
    business_id: String(form.get("business_id") ?? "") || null,
    is_team: true,
    can_delegate_to: true,
  });
  revalidatePath("/settings");
}

export async function logExpense(form: FormData) {
  const amount = Number(form.get("amount"));
  if (!Number.isFinite(amount) || amount <= 0) return;
  await (await db()).from("expenses").insert({
    amount,
    currency: String(form.get("currency") ?? "INR"),
    merchant: String(form.get("merchant") ?? "") || null,
    business_id: String(form.get("business_id") ?? "") || null,
    source: "manual",
  });
  revalidatePath("/money");
}

/** Adds a Microsoft 365 shared mailbox (e.g. contact@) read through a connected user's login. */
export async function addSharedMailbox(form: FormData) {
  const address = String(form.get("address") ?? "").trim().toLowerCase();
  const via = String(form.get("via") ?? "");
  if (!address.includes("@") || !via) return;
  const { data, error } = await (await db())
    .from("connected_accounts")
    .upsert(
      {
        provider: "microsoft",
        external_account_id: address,
        display_name: address,
        business_id: String(form.get("business_id") ?? "") || null,
        mailbox_type: "shared",
        token_account_id: via,
        send_as: [address],
        status: "active",
      },
      { onConflict: "provider,external_account_id" },
    )
    .select("id")
    .single();
  if (error) throw error;
  after(async () => {
    await renewOutlookSubscriptions(data.id).catch((e) => console.error("subscribe failed", e));
    await runSync({ accountIds: [data.id], calendars: false });
  });
  revalidatePath("/settings");
}

/** Undo a close Martha made from a later email. */
export async function reopenTask(id: string) {
  await (await db()).from("tasks").update({ status: "todo", completed_at: null, closed_by: null, closed_reason: null }).eq("id", id);
  toClickUp(id);
  revalidatePath("/", "layout");
}
