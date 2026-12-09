"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { serverClient, currentOwner } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { ymdIST } from "@/lib/life/format";
import { INCOME_KINDS, logIncome, markFixedPaid, undoFixedPaid, type IncomeKind } from "@/lib/money/book";
import { bookLine, closeImportsIfDone, readStatement } from "@/lib/money/statements";

async function db() {
  if (!(await currentOwner())) throw new Error("Not signed in");
  return serverClient();
}
const str = (f: FormData, k: string) => {
  const v = String(f.get(k) ?? "").trim();
  return v || null;
};
const num = (f: FormData, k: string) => {
  const raw = String(f.get(k) ?? "").trim();
  const v = Number(raw.replace(/[,₹$\s]/g, ""));
  return raw !== "" && Number.isFinite(v) ? v : null;
};
const done = () => {
  revalidatePath("/money");
  revalidatePath("/money/audit");
  revalidatePath("/", "layout");
};

/** Tick a fixed cost as paid for this month. Nothing counts as spent until this happens. */
export async function payFixed(id: string, form: FormData) {
  await markFixedPaid(await db(), id, { amount: num(form, "amount"), paidOn: str(form, "paid_on"), account: str(form, "account"), source: "manual" });
  done();
}

/** One-tap "paid" from Home: full amount, today, the item's usual account. */
export async function payFixedNow(id: string) {
  await markFixedPaid(await db(), id, { source: "manual" });
  done();
}

export async function unpayFixed(paymentId: string) {
  await undoFixedPaid(await db(), paymentId);
  done();
}

export async function setFixedAccount(id: string, form: FormData) {
  const d = await db();
  const patch: Record<string, unknown> = { account: str(form, "account") };
  const day = num(form, "due_day");
  if (day != null) patch.due_day = day >= 1 && day <= 31 ? Math.round(day) : null;
  patch.personal = form.get("personal") !== "no";
  await d.from("recurring_items").update(patch).eq("id", id);
  done();
}

/** Money that actually landed. */
export async function receiveIncome(form: FormData) {
  const amount = num(form, "amount");
  if (!amount || amount <= 0) return;
  const kind = (INCOME_KINDS as readonly string[]).includes(str(form, "kind") ?? "") ? (str(form, "kind") as IncomeKind) : "income";
  await logIncome(await db(), { amount, account: str(form, "account"), fromName: str(form, "from_name"), kind, receivedOn: str(form, "received_on") ?? ymdIST(), source: "manual" });
  done();
}

export async function removeIncome(id: string) {
  await (await db()).from("income_receipts").delete().eq("id", id);
  done();
}

/** Weekly audit: upload a statement; Martha reads it in the background. */
export async function uploadStatement(form: FormData): Promise<{ ok: boolean; message: string }> {
  const d = await db();
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { ok: false, message: "Choose a statement file." };
  if (file.size > 4 * 1024 * 1024) return { ok: false, message: "That file is over 4 MB. Export a shorter date range." };
  const name = file.name || "statement";
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (!["pdf", "csv", "txt", "tsv"].includes(ext)) return { ok: false, message: "Upload a PDF or CSV statement. For Excel, save it as CSV first." };
  const account = str(form, "account");
  const path = `${ymdIST()}/${crypto.randomUUID()}.${ext}`;
  const { error } = await d.storage.from("statements").upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type || (ext === "pdf" ? "application/pdf" : "text/csv") });
  if (error) return { ok: false, message: "Couldn't save the file. Try again." };
  const { data: imp, error: e2 } = await d.from("statement_imports").insert({ account, file_name: name, file_path: path, status: "reading" }).select("id").single();
  if (e2 || !imp) return { ok: false, message: "Couldn't start reading it. Try again." };
  after(async () => {
    try {
      await readStatement(adminClient(), imp.id);
    } catch (e) {
      console.error("statement read failed", e);
    }
    revalidatePath("/money/audit");
  });
  done();
  return { ok: true, message: "Got it. I'm reading it now; the lines appear here in a minute or two." };
}

export async function retryStatement(importId: string) {
  const d = await db();
  await d.from("statement_imports").update({ status: "reading", error: null }).eq("id", importId);
  after(async () => {
    await readStatement(adminClient(), importId).catch((e) => console.error("statement read failed", e));
    revalidatePath("/money/audit");
  });
  done();
}

export async function bookStatementLine(id: string, form: FormData) {
  const d = await db();
  const recurring = str(form, "recurring_id");
  let bookAs = str(form, "book_as") ?? undefined;
  // Picking a fixed cost means it's that payment, whatever the type box says.
  if (recurring && (bookAs === "expense" || bookAs === "fixed")) bookAs = "fixed";
  await bookLine(d, id, { book_as: bookAs, category: str(form, "category") ?? undefined, recurring_id: recurring ?? (bookAs === "fixed" ? undefined : null) });
  await closeImportsIfDone(d);
  done();
}

export async function ignoreStatementLine(id: string) {
  const d = await db();
  await bookLine(d, id, { book_as: "ignore" });
  await closeImportsIfDone(d);
  done();
}

/** Book every pending line as Martha suggested. */
export async function bookAllSuggested(importId: string) {
  const d = await db();
  const { data } = await d.from("statement_lines").select("id").eq("import_id", importId).eq("status", "pending").order("txn_date");
  for (const l of data ?? []) await bookLine(d, l.id).catch((e) => console.error("book line failed", l.id, e));
  await closeImportsIfDone(d);
  done();
}
