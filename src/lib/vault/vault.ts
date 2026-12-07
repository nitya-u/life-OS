import "server-only";
import { adminClient } from "../supabase/admin";
import { notion, plain, dateOf, text, type NotionPage } from "../notion/client";
import { ensureNotion } from "../notion/sync";

/**
 * Personal documents (Nitya's rule, 7 Dec 2026): passport, PAN, bank details and scans are kept
 * in Notion, in the "Documents" database Haven creates in her workspace. There is no separate
 * encrypted vault for now. Passwords stay in Apple Passwords; passwords, PINs, CVVs and OTPs are
 * never saved anywhere by Haven. Numbers are not read out on calls or shared over the Claude
 * app connector; Nitya sees them in Haven or in Notion.
 */
export const VAULT_KINDS = ["passport", "pan", "aadhaar", "driving_licence", "voter_id", "bank_account", "insurance", "vehicle", "property", "tax", "other"] as const;
export type VaultKind = (typeof VAULT_KINDS)[number];

const FORBIDDEN = /\b(password|passcode|pwd|pin|cvv|cvc|otp|one[- ]time|upi pin|mpin|net ?banking login)\b/i;

/** Refuses anything that looks like a password, PIN, CVV or one-time code. */
export function assertAllowed(...texts: (string | null | undefined)[]) {
  for (const t of texts) if (t && FORBIDDEN.test(t)) throw new Error("Passwords, PINs, CVVs and one-time codes are never saved. Keep those in Apple Passwords.");
}

export type Via = "app" | "chat" | "mcp" | "voice";

async function log(action: string, pageId: string | null, via: Via) {
  await adminClient().from("vault_access_log").insert({ item_id: null, action: pageId ? `${action}:${pageId}` : action, via });
}

const hint = (n: string | null) => (n ? n.replace(/[\s-]/g, "").slice(-4) : null);

type Doc = { id: string; kind: string; title: string; holder: string | null; number: string | null; details: string | null; issued_on: string | null; expires_on: string | null; url: string };

function fromPage(p: NotionPage): Doc {
  const pr = p.properties;
  return {
    id: p.id,
    kind: plain(pr.Kind) || "other",
    title: plain(pr.Name),
    holder: plain(pr.Holder) || null,
    number: plain(pr.Number) || null,
    details: plain(pr.Details) || null,
    issued_on: dateOf(pr.Issued),
    expires_on: dateOf(pr.Expires),
    url: p.url,
  };
}

/** Uploads a scan to Notion (single-part, under 20 MB) and returns the file upload id to attach. */
export async function storeVaultFile(file: File): Promise<string> {
  const ext = (file.name.split(".").pop() ?? "").toLowerCase();
  if (!["pdf", "jpg", "jpeg", "png", "heic", "webp"].includes(ext)) throw new Error("Scans must be PDF, JPG, PNG, HEIC or WEBP");
  if (file.size > 20 * 1024 * 1024) throw new Error("Scans must be under 20 MB");
  const up = await notion<{ id: string; upload_url: string }>("/file_uploads", { method: "POST", body: { filename: file.name, content_type: file.type || undefined } });
  const form = new FormData();
  form.set("file", file, file.name);
  const res = await fetch(up.upload_url, { method: "POST", headers: { Authorization: `Bearer ${process.env.NOTION_TOKEN}`, "Notion-Version": "2025-09-03" }, body: form });
  if (!res.ok) throw new Error(`Notion upload ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return `notion-upload:${up.id}`;
}

export async function saveVaultItem(
  input: { kind: VaultKind; title: string; holder?: string | null; number?: string | null; details?: string | null; issued_on?: string | null; expires_on?: string | null; file_path?: string | null },
  via: Via,
) {
  assertAllowed(input.title, input.details);
  const dbs = await ensureNotion();
  const number = input.number?.replace(/\s+/g, " ").trim() || null;
  const date = (d?: string | null) => (d ? { date: { start: d } } : { date: null });
  const uploadId = input.file_path?.startsWith("notion-upload:") ? input.file_path.slice("notion-upload:".length) : null;
  const page = await notion<NotionPage>("/pages", {
    method: "POST",
    body: {
      parent: { type: "data_source_id", data_source_id: dbs.documents.ds },
      properties: {
        Name: { title: text(input.title) },
        Kind: { select: { name: input.kind } },
        Holder: { rich_text: text(input.holder ?? "") },
        Number: { rich_text: text(number ?? "") },
        Details: { rich_text: text(input.details ?? "") },
        Issued: date(input.issued_on),
        Expires: date(input.expires_on),
      },
      ...(uploadId ? { children: [{ object: "block", type: "file", file: { type: "file_upload", file_upload: { id: uploadId } } }] } : {}),
    },
  });
  await log("create", page.id, via);
  // Expiring documents get a renewal reminder in life admin (no numbers there).
  if (input.expires_on) {
    await adminClient().from("life_admin").insert({ title: `${input.title} renewal`, category: "identity", kept_in: "Notion > Documents", renews_on: input.expires_on, remind_days_before: 90 });
  }
  return { id: page.id, title: input.title, number_hint: hint(number), expires_on: input.expires_on ?? null };
}

async function allDocs(): Promise<Doc[]> {
  const dbs = await ensureNotion();
  const out: Doc[] = [];
  let cursor: string | undefined;
  do {
    const r = await notion<{ results: NotionPage[]; next_cursor: string | null }>(`/data_sources/${dbs.documents.ds}/query`, { method: "POST", body: { page_size: 100, start_cursor: cursor } });
    out.push(...r.results.filter((p) => !p.in_trash && !p.archived).map(fromPage));
    cursor = r.next_cursor ?? undefined;
  } while (cursor);
  return out;
}

/** Lists documents without their numbers (safe anywhere): last 4 characters only. */
export async function listVault(query?: string) {
  const q = query?.toLowerCase().trim();
  return (await allDocs())
    .filter((d) => !q || [d.title, d.kind, d.holder ?? ""].some((s) => s.toLowerCase().includes(q)))
    .sort((a, b) => a.title.localeCompare(b.title))
    .map((d) => ({ id: d.id, kind: d.kind, title: d.title, holder: d.holder, number_hint: hint(d.number), issued_on: d.issued_on, expires_on: d.expires_on, file_path: d.url }));
}

/** A document's full number and details. In Haven (app or chat) only, never read out on a call or sent to the Claude app. */
export async function revealVaultItem(id: string, via: Via) {
  if (via === "mcp" || via === "voice") throw new Error("Document numbers are only shown inside Haven or Notion.");
  const d = fromPage(await notion<NotionPage>(`/pages/${id}`));
  await log("reveal", id, via);
  return { id: d.id, kind: d.kind, title: d.title, holder: d.holder, number: d.number, details: d.details, issued_on: d.issued_on, expires_on: d.expires_on, file_path: d.url };
}

/** Moves the Notion page to trash (Nitya can restore it from Notion for 30 days). */
export async function deleteVaultItem(id: string, via: Via) {
  await notion(`/pages/${id}`, { method: "PATCH", body: { in_trash: true } });
  await log("delete", id, via);
}

/** The first scan attached to a document page. */
export async function readVaultFile(id: string, via: Via): Promise<{ bytes: Buffer; mime: string; name: string }> {
  if (via === "mcp" || via === "voice") throw new Error("Scans are only shown inside Haven or Notion.");
  const page = fromPage(await notion<NotionPage>(`/pages/${id}`));
  const blocks = await notion<{ results: { type: string; [k: string]: unknown }[] }>(`/blocks/${id}/children?page_size=100`);
  const fileBlock = blocks.results.find((b) => ["file", "pdf", "image"].includes(b.type));
  const f = fileBlock?.[fileBlock.type] as { type: string; file?: { url: string }; external?: { url: string }; name?: string } | undefined;
  const url = f?.file?.url ?? f?.external?.url;
  if (!url) throw new Error("No scan attached to this document");
  const res = await fetch(url);
  if (!res.ok) throw new Error("Couldn't download the scan from Notion");
  await log("view_file", id, via);
  return { bytes: Buffer.from(await res.arrayBuffer()), mime: res.headers.get("content-type") ?? "application/octet-stream", name: f?.name ?? `${page.title}` };
}
