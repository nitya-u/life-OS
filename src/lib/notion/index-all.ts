import "server-only";
import { adminClient } from "../supabase/admin";
import { indexItem } from "../search-index";
import { redactSensitive } from "../redact";
import { getState, setState } from "../connectors/store";
import { notion, notionConfigured, type NotionPage, type NotionProp, type RichText } from "./client";
import { ensureNotion } from "./sync";

/**
 * Martha reads Nitya's whole Notion workspace (his rule, 7 Dec 2026), including the pages
 * imported from Obsidian. Every run lists every page the integration can see (cheap: 100 per
 * call), re-reads only pages edited since last time, and stores their text in notion_pages
 * plus search_chunks (so search_memory finds them). A finished listing pass removes pages that
 * were deleted. The Documents database (ID and account numbers) is never indexed.
 */

type SearchPage = NotionPage & { parent?: { type: string; data_source_id?: string; database_id?: string; page_id?: string; block_id?: string } };
type Block = { id: string; type: string; has_children?: boolean; [k: string]: unknown };
type IndexState = { cursor: string | null; passStartedAt: string };

const MAX_CHARS = 30_000;

export function pageTitle(p: Pick<NotionPage, "properties">): string {
  for (const v of Object.values(p.properties ?? {})) if (v.type === "title") return (v.title ?? []).map((t) => t.plain_text).join("").trim();
  return "";
}

/** Database-row properties as "Name: value" lines (title excluded), so a row's fields are searchable. */
export function propertyLines(props: Record<string, NotionProp & { checkbox?: boolean; people?: { name?: string }[]; status?: { name: string } | null }>): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v.type === "title") continue;
    let s = "";
    if (v.rich_text) s = v.rich_text.map((t) => t.plain_text).join("");
    else if (v.select) s = v.select.name;
    else if (v.status) s = v.status.name;
    else if (v.multi_select) s = v.multi_select.map((m) => m.name).join(", ");
    else if (v.date) s = v.date.start;
    else if (v.number != null) s = String(v.number);
    else if (v.checkbox != null && v.type === "checkbox") s = v.checkbox ? "yes" : "";
    else s = v.email ?? v.phone_number ?? v.url ?? "";
    if (s.trim()) out.push(`${k}: ${s.trim()}`);
  }
  return out;
}

/** One block as a line of text (headings, lists, to-dos, tables, callouts...). */
export function blockLine(b: Block): string {
  const body = b[b.type] as { rich_text?: RichText; cells?: RichText[]; checked?: boolean; title?: string } | undefined;
  if (!body) return "";
  if (b.type === "table_row" && body.cells) return body.cells.map((c) => c.map((t) => t.plain_text).join("")).join(" | ");
  if (b.type === "child_page" || b.type === "child_database") return body.title ? `[${b.type === "child_page" ? "Page" : "Database"}: ${body.title}]` : "";
  const t = (body.rich_text ?? []).map((r) => r.plain_text).join("");
  if (!t) return "";
  switch (b.type) {
    case "heading_1": return `# ${t}`;
    case "heading_2": return `## ${t}`;
    case "heading_3": return `### ${t}`;
    case "bulleted_list_item": return `- ${t}`;
    case "numbered_list_item": return `1. ${t}`;
    case "to_do": return `- [${body.checked ? "x" : " "}] ${t}`;
    default: return t;
  }
}

/** A page's text including nested blocks (toggles, lists, tables, columns), not child pages. */
async function fullText(pageId: string, depth = 0, acc = { n: 0 }): Promise<string[]> {
  const out: string[] = [];
  let cursor: string | undefined;
  do {
    const r = await notion<{ results: Block[]; next_cursor: string | null }>(`/blocks/${pageId}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ""}`);
    for (const b of r.results) {
      const line = blockLine(b);
      if (line) {
        out.push("  ".repeat(depth) + line);
        acc.n += line.length;
      }
      if (b.has_children && depth < 3 && b.type !== "child_page" && b.type !== "child_database" && acc.n < MAX_CHARS) {
        out.push(...(await fullText(b.id, depth + 1, acc)));
      }
    }
    cursor = r.next_cursor ?? undefined;
  } while (cursor && acc.n < MAX_CHARS);
  return out;
}

export async function runNotionIndex(budgetMs = 110_000): Promise<Record<string, unknown>> {
  if (!notionConfigured()) return { skipped: "not connected" };
  const started = Date.now();
  const db = adminClient();
  const dbs = await ensureNotion();
  const blocked = new Set([dbs.documents.ds, dbs.documents.db].map((s) => s.replace(/-/g, "")));
  const state = (await getState<IndexState>("notion.index")) ?? { cursor: null, passStartedAt: new Date().toISOString() };
  let cursor = state.cursor;
  let listed = 0, read = 0, failed = 0;
  let finished = false;

  while (Date.now() - started < budgetMs) {
    const r = await notion<{ results: SearchPage[]; next_cursor: string | null; has_more: boolean }>("/search", {
      method: "POST",
      body: { filter: { property: "object", value: "page" }, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) },
    });
    const pages = r.results.filter((p) => !p.archived && !p.in_trash);
    listed += pages.length;
    const ids = pages.map((p) => p.id);
    const { data: known } = ids.length
      ? await db.from("notion_pages").select("notion_id, last_edited").in("notion_id", ids)
      : { data: [] as { notion_id: string; last_edited: string | null }[] };
    const edited = new Map((known ?? []).map((k) => [k.notion_id, k.last_edited ? new Date(k.last_edited).getTime() : 0]));
    const now = new Date().toISOString();
    if (ids.length) await db.from("notion_pages").update({ seen_at: now }).in("notion_id", ids);

    for (const p of pages) {
      const parent = (p.parent?.data_source_id ?? p.parent?.database_id ?? "").replace(/-/g, "");
      if (parent && blocked.has(parent)) continue;
      if (edited.get(p.id) === new Date(p.last_edited_time).getTime()) continue;
      if (Date.now() - started > budgetMs) break;
      try {
        const title = pageTitle(p) || "Untitled";
        const props = propertyLines(p.properties as never);
        const body = (await fullText(p.id)).join("\n");
        const content = redactSensitive([...props, body].filter(Boolean).join("\n")).slice(0, MAX_CHARS);
        const { data: row, error } = await db
          .from("notion_pages")
          .upsert(
            { notion_id: p.id, title, url: p.url, parent_id: p.parent?.page_id ?? p.parent?.data_source_id ?? p.parent?.database_id ?? null, last_edited: p.last_edited_time, content, seen_at: now, indexed_at: now },
            { onConflict: "notion_id" },
          )
          .select("id")
          .single();
        if (error) throw error;
        await indexItem({ source: "notion_pages", sourceId: row.id, text: `Notion page "${title}"\n${content}`, occurredAt: p.last_edited_time });
        read++;
      } catch (e) {
        failed++;
        console.error("notion-index page failed", p.id, e instanceof Error ? e.message : e);
      }
    }
    if (Date.now() - started > budgetMs && r.has_more) break;
    if (!r.has_more) {
      finished = true;
      break;
    }
    cursor = r.next_cursor;
  }

  let removed = 0;
  if (finished) {
    // Pages not seen in a whole pass were deleted or unshared: drop them and their chunks.
    const { data: gone } = await db.from("notion_pages").select("id").lt("seen_at", state.passStartedAt);
    for (const g of gone ?? []) {
      await db.from("search_chunks").delete().eq("source_table", "notion_pages").eq("source_id", g.id);
      await db.from("notion_pages").delete().eq("id", g.id);
      removed++;
    }
    await setState("notion.index", { cursor: null, passStartedAt: new Date().toISOString() });
  } else {
    await setState("notion.index", { cursor, passStartedAt: state.passStartedAt });
  }
  return { listed, read, failed, removed, passDone: finished };
}

/** Finds Notion pages by title words, then by content. */
export async function findNotionPages(query: string, limit = 8) {
  const db = adminClient();
  const q = query.trim();
  const { data: byTitle } = await db.from("notion_pages").select("id, notion_id, title, url, last_edited").ilike("title", `%${q.replace(/[%_]/g, "")}%`).limit(limit);
  if (byTitle?.length) return byTitle;
  const { data } = await db
    .from("notion_pages")
    .select("id, notion_id, title, url, last_edited")
    .textSearch("content", q, { type: "websearch", config: "english" })
    .limit(limit);
  return data ?? [];
}

export async function readNotionPage(ref: string): Promise<{ title: string; url: string | null; content: string } | null> {
  const db = adminClient();
  const id = ref.trim();
  const isId = /^[0-9a-f-]{32,36}$/i.test(id);
  const { data } = isId
    ? await db.from("notion_pages").select("title, url, content").or(`notion_id.eq.${id},id.eq.${id}`).maybeSingle()
    : await db.from("notion_pages").select("title, url, content").ilike("title", id.replace(/[%_]/g, "")).limit(1).maybeSingle();
  if (data) return data;
  if (!isId) {
    const hits = await findNotionPages(id, 1);
    if (hits[0]) return readNotionPage(hits[0].notion_id);
  }
  return null;
}
