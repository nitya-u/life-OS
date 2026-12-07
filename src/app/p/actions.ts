"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentPartner, serverClient } from "@/lib/supabase/server";

const str = (f: FormData, k: string) => {
  const v = String(f.get(k) ?? "").trim();
  return v || null;
};

async function partnerDb() {
  const p = await currentPartner();
  if (!p) throw new Error("Not signed in");
  return { p, d: await serverClient() };
}

/** Leave something for Nitya: a task, a note, a question or a plan. Martha surfaces it on Nitya's Home. */
export async function leaveForNitya(form: FormData) {
  const body = str(form, "body");
  if (!body) return;
  const kind = ["task", "note", "question", "plan"].includes(str(form, "kind") ?? "") ? str(form, "kind")! : "task";
  const { p, d } = await partnerDb();
  await d.from("partner_requests").insert({ from_user: p.user.id, body, kind, due_on: str(form, "due_on") });
  revalidatePath("/p");
}

export async function logMyExpense(form: FormData) {
  const amount = Number(String(form.get("amount") ?? "").replace(/[,₹$\s]/g, ""));
  if (!Number.isFinite(amount) || amount <= 0) return;
  const { p, d } = await partnerDb();
  await d.from("expenses").insert({
    amount,
    currency: str(form, "currency") ?? "INR",
    merchant: str(form, "merchant"),
    category: str(form, "category"),
    paid_by: str(form, "paid_by") === "joint" ? "joint" : "partner",
    household: true,
    logged_by: p.user.id,
    source: "manual",
  });
  revalidatePath("/p");
}

export async function addSharedRecord(form: FormData) {
  const title = str(form, "title");
  if (!title) return;
  const { p, d } = await partnerDb();
  const cats = ["vehicle", "insurance", "home", "health", "legal", "identity", "subscription", "tax", "other"];
  await d.from("life_admin").insert({
    title,
    category: cats.includes(str(form, "category") ?? "") ? str(form, "category") : "other",
    provider: str(form, "provider"),
    renews_on: str(form, "renews_on"),
    notes: str(form, "notes"),
    shared: true,
    added_by: p.user.id,
  });
  revalidatePath("/p");
}

export async function signOut() {
  await (await serverClient()).auth.signOut();
  redirect("/login");
}
