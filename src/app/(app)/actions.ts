"use server";
import { revalidatePath } from "next/cache";
import { serverClient, currentOwner } from "@/lib/supabase/server";

async function db() {
  if (!(await currentOwner())) throw new Error("Not signed in");
  return serverClient();
}

export async function acceptTask(id: string) {
  await (await db()).from("tasks").update({ status: "todo", owner: "me" }).eq("id", id);
  revalidatePath("/", "layout");
}

export async function delegateTask(id: string, personId: string) {
  await (await db()).from("tasks").update({ status: "waiting", owner: "delegate", assignee_id: personId }).eq("id", id);
  revalidatePath("/", "layout");
}

export async function dismissTask(id: string) {
  await (await db()).from("tasks").update({ status: "dropped" }).eq("id", id);
  revalidatePath("/", "layout");
}

export async function completeTask(id: string) {
  await (await db()).from("tasks").update({ status: "done", completed_at: new Date().toISOString() }).eq("id", id);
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
