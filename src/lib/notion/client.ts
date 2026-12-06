import "server-only";
import { env } from "../env";

export const NOTION_VERSION = "2025-09-03";
export class NotionNotConfigured extends Error {
  constructor() {
    super("Notion isn't connected yet (NOTION_TOKEN missing)");
  }
}
export const notionConfigured = () => !!process.env.NOTION_TOKEN;

let last = 0;
/** Notion allows ~3 requests/second per integration: space calls 350ms apart and honour 429 Retry-After. */
export async function notion<T = Record<string, unknown>>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = env.notionToken();
  if (!token) throw new NotionNotConfigured();
  for (let attempt = 0; attempt < 5; attempt++) {
    const wait = last + 350 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    const res = await fetch(`https://api.notion.com/v1${path}`, {
      method: init.method ?? "GET",
      headers: { Authorization: `Bearer ${token}`, "Notion-Version": NOTION_VERSION, "Content-Type": "application/json" },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
    if (res.status === 429 || res.status >= 500) {
      const ra = Number(res.headers.get("Retry-After") ?? 0);
      await new Promise((r) => setTimeout(r, Math.min(ra ? ra * 1000 : 1000 * 2 ** attempt, 15_000)));
      continue;
    }
    const json = (await res.json()) as T & { message?: string };
    if (!res.ok) throw new Error(`Notion ${res.status} ${path}: ${json.message ?? ""}`.slice(0, 300));
    return json;
  }
  throw new Error(`Notion kept rate-limiting ${path}`);
}

// ---- Property helpers (pure) -------------------------------------------------
export type RichText = { plain_text: string }[];
export type NotionProp = {
  type: string;
  title?: RichText;
  rich_text?: RichText;
  date?: { start: string } | null;
  select?: { name: string } | null;
  multi_select?: { name: string }[];
  email?: string | null;
  phone_number?: string | null;
  url?: string | null;
  number?: number | null;
};
export type NotionPage = { id: string; url: string; last_edited_time: string; archived?: boolean; in_trash?: boolean; properties: Record<string, NotionProp> };

export const text = (s: string) => [{ type: "text", text: { content: s.slice(0, 2000) } }];
export const plain = (p?: NotionProp) => {
  if (!p) return "";
  const rt = p.title ?? p.rich_text;
  if (rt) return rt.map((t) => t.plain_text).join("");
  if (p.select) return p.select.name;
  if (p.multi_select) return p.multi_select.map((s) => s.name).join(", ");
  return p.email ?? p.phone_number ?? p.url ?? (p.number != null ? String(p.number) : "") ?? "";
};
export const dateOf = (p?: NotionProp) => p?.date?.start ?? null;

/** Paragraph blocks for long text, split under Notion's 2,000-character limit. */
export function paragraphs(body: string) {
  const parts = body.split(/\n{2,}/).flatMap((para) => para.match(/[\s\S]{1,1900}/g) ?? []);
  return parts.slice(0, 90).map((p) => ({ object: "block", type: "paragraph", paragraph: { rich_text: text(p) } }));
}

/** Reads a page's text content (top-level blocks only), for journal entries written in Notion. */
export async function pageText(pageId: string): Promise<string> {
  const out: string[] = [];
  let cursor: string | undefined;
  do {
    const r = await notion<{ results: { type: string; [k: string]: unknown }[]; next_cursor: string | null }>(
      `/blocks/${pageId}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ""}`,
    );
    for (const b of r.results) {
      const rt = (b[b.type] as { rich_text?: RichText } | undefined)?.rich_text;
      if (rt?.length) out.push(rt.map((t) => t.plain_text).join(""));
    }
    cursor = r.next_cursor ?? undefined;
  } while (cursor && out.join("\n").length < 40_000);
  return out.join("\n\n");
}
