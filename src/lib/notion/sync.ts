import "server-only";
import { adminClient } from "../supabase/admin";
import { indexItem } from "../search-index";
import { redactSensitive } from "../redact";
import { getState, setState } from "../connectors/store";
import { dateOf, notion, notionConfigured, pageText, paragraphs, plain, text, type NotionPage } from "./client";

/**
 * Notion is Nitya's knowledge base. Haven keeps five databases inside a page named "Haven"
 * that Nitya shares with the integration:
 *   Journal, Family & friends  — Nitya writes here; mirrored into Haven for search and coaching.
 *   Life admin, Meeting notes  — Haven writes here so it's browsable and editable in Notion.
 *   Weekly reviews             — Martha's weekly plan/review pages (filled by the planning layer).
 *   Documents                  — passport, PAN, bank details and scans (Nitya's rule, 7 Dec 2026).
 * Passwords, PINs, CVVs and OTPs never go anywhere.
 */
type Db = { db: string; ds: string };
export type NotionDbs = { root: string; personal?: string; journal: Db; people: Db; life_admin: Db; meetings: Db; reviews: Db; documents: Db };

const SCHEMAS: Record<Exclude<keyof NotionDbs, "root" | "personal">, { title: string; emoji: string; properties: Record<string, unknown> }> = {
  journal: {
    title: "Journal",
    emoji: "📓",
    properties: { Name: { title: {} }, Date: { date: {} }, Mood: { select: { options: ["1", "2", "3", "4", "5"].map((name) => ({ name })) } }, Tags: { multi_select: {} } },
  },
  people: {
    title: "Family & friends",
    emoji: "👪",
    properties: { Name: { title: {} }, Relationship: { rich_text: {} }, Birthday: { date: {} }, Email: { email: {} }, Phone: { phone_number: {} }, Notes: { rich_text: {} } },
  },
  life_admin: {
    title: "Life admin",
    emoji: "🗂️",
    properties: {
      Name: { title: {} },
      Category: { select: { options: ["vehicle", "insurance", "home", "health", "legal", "identity", "subscription", "tax", "other"].map((name) => ({ name })) } },
      Provider: { rich_text: {} },
      "Renews on": { date: {} },
      "Last done": { date: {} },
      "Kept in": { rich_text: {} },
      Notes: { rich_text: {} },
    },
  },
  meetings: {
    title: "Meeting notes",
    emoji: "🗒️",
    properties: { Name: { title: {} }, Date: { date: {} }, Business: { select: {} }, "Google Doc": { url: {} } },
  },
  documents: {
    title: "Documents",
    emoji: "🪪",
    properties: {
      Name: { title: {} },
      Kind: { select: { options: ["passport", "pan", "aadhaar", "driving_licence", "voter_id", "bank_account", "insurance", "vehicle", "property", "tax", "other"].map((name) => ({ name })) } },
      Holder: { rich_text: {} },
      Number: { rich_text: {} },
      Issued: { date: {} },
      Expires: { date: {} },
      Details: { rich_text: {} },
    },
  },
  reviews: {
    title: "Weekly reviews",
    emoji: "🧭",
    properties: { Name: { title: {} }, Week: { date: {} } },
  },
};

async function findRootPage(): Promise<string> {
  const r = await notion<{ results: (NotionPage & { parent: { type: string } })[] }>("/search", {
    method: "POST",
    body: { query: "Haven", filter: { property: "object", value: "page" }, page_size: 20 },
  });
  const exact = r.results.find((p) => Object.values(p.properties).some((v) => v.type === "title" && plain(v).trim().toLowerCase() === "haven"));
  if (!exact) throw new Error('Share a Notion page named "Haven" with the Haven integration so Martha has somewhere to build');
  return exact.id;
}

async function createDb(parent: string, key: Exclude<keyof NotionDbs, "root" | "personal">): Promise<Db> {
  const s = SCHEMAS[key];
  const created = await notion<{ id: string; data_sources?: { id: string }[] }>("/databases", {
    method: "POST",
    body: { parent: { type: "page_id", page_id: parent }, title: text(s.title), icon: { type: "emoji", emoji: s.emoji }, initial_data_source: { properties: s.properties } },
  });
  let ds = created.data_sources?.[0]?.id;
  if (!ds) ds = (await notion<{ data_sources: { id: string }[] }>(`/databases/${created.id}`)).data_sources[0].id;
  return { db: created.id, ds };
}

/** Finds or creates Haven's databases. Idempotent: ids are kept in connector_state. */
export async function ensureNotion(): Promise<NotionDbs> {
  const have = await getState<NotionDbs>("notion.dbs");
  if (have && SCHEMA_KEYS.every((k) => have[k])) return have;
  const root = have?.root ?? (await findRootPage());
  const out = { ...(have ?? {}), root } as NotionDbs;
  for (const k of SCHEMA_KEYS) if (!out[k]) out[k] = await createDb(k === "documents" ? (out.personal ?? root) : root, k);
  await setState("notion.dbs", out);
  return out;
}
const SCHEMA_KEYS = Object.keys(SCHEMAS) as Exclude<keyof NotionDbs, "root" | "personal">[];

async function queryAll(ds: string, since?: string): Promise<NotionPage[]> {
  const pages: NotionPage[] = [];
  let cursor: string | undefined;
  do {
    const r = await notion<{ results: NotionPage[]; next_cursor: string | null }>(`/data_sources/${ds}/query`, {
      method: "POST",
      body: {
        page_size: 100,
        start_cursor: cursor,
        ...(since ? { filter: { timestamp: "last_edited_time", last_edited_time: { on_or_after: since } } } : {}),
        sorts: [{ timestamp: "last_edited_time", direction: "ascending" }],
      },
    });
    pages.push(...r.results);
    cursor = r.next_cursor ?? undefined;
  } while (cursor && pages.length < 1000);
  return pages;
}

async function linkFor(kind: string, localId: string) {
  const { data } = await adminClient().from("notion_links").select("notion_page_id, synced_at").eq("kind", kind).eq("local_id", localId).maybeSingle();
  return data;
}
async function localFor(kind: string, pageId: string) {
  const { data } = await adminClient().from("notion_links").select("local_id").eq("kind", kind).eq("notion_page_id", pageId).maybeSingle();
  return data?.local_id ?? null;
}
async function saveLink(kind: string, localId: string, pageId: string) {
  await adminClient().from("notion_links").upsert({ kind, local_id: localId, notion_page_id: pageId, synced_at: new Date().toISOString() });
}

// ---- Pull: what Nitya writes in Notion ------------------------------------------

export async function pullJournal(dbs: NotionDbs): Promise<number> {
  const cursorKey = "notion.pull.journal";
  const since = (await getState<{ at: string }>(cursorKey))?.at;
  const pages = await queryAll(dbs.journal.ds, since);
  const db = adminClient();
  let n = 0;
  for (const p of pages) {
    const localId = await localFor("journal", p.id);
    if (p.archived || p.in_trash) {
      if (localId) await db.from("journal_entries").delete().eq("id", localId).eq("source", "notion");
      continue;
    }
    const title = plain(p.properties.Name);
    const body = redactSensitive([title, await pageText(p.id)].filter(Boolean).join("\n\n"));
    if (!body.trim()) continue;
    const mood = Number(plain(p.properties.Mood)) || null;
    const tags = p.properties.Tags?.multi_select?.map((t) => t.name) ?? [];
    const row = { title, body, mood, tags, written_at: dateOf(p.properties.Date) ?? p.last_edited_time, updated_at: new Date().toISOString() };
    let id = localId;
    if (id) await db.from("journal_entries").update(row).eq("id", id);
    else {
      const { data, error } = await db.from("journal_entries").insert({ ...row, source: "notion" }).select("id").single();
      if (error) throw error;
      id = data.id;
      await saveLink("journal", id!, p.id);
    }
    await indexItem({ source: "journal_entries", sourceId: id!, occurredAt: row.written_at, text: `Journal${title ? `: ${title}` : ""}\n${body}` });
    n++;
  }
  if (pages.length) await setState(cursorKey, { at: pages[pages.length - 1].last_edited_time });
  return n;
}

export async function pullPeople(dbs: NotionDbs): Promise<number> {
  const cursorKey = "notion.pull.people";
  const since = (await getState<{ at: string }>(cursorKey))?.at;
  const pages = await queryAll(dbs.people.ds, since);
  const db = adminClient();
  const { data: personal } = await db.from("businesses").select("id").eq("slug", "personal").maybeSingle();
  let n = 0;
  for (const p of pages) {
    const localId = await localFor("person", p.id);
    if (p.archived || p.in_trash) continue;
    const name = plain(p.properties.Name).trim();
    if (!name) continue;
    const email = p.properties.Email?.email?.toLowerCase() ?? null;
    const row = {
      name,
      relationship: plain(p.properties.Relationship) || null,
      birthday: dateOf(p.properties.Birthday),
      phone: p.properties.Phone?.phone_number ?? null,
      notes: redactSensitive(plain(p.properties.Notes)) || null,
      emails: email ? [email] : [],
      business_id: personal?.id ?? null,
      source: "notion",
    };
    let id = localId;
    if (id) await db.from("people").update(row).eq("id", id);
    else {
      const { data: known } = email ? await db.from("people").select("id").contains("emails", [email]).limit(1).maybeSingle() : { data: null };
      if (known) {
        id = known.id;
        await db.from("people").update(row).eq("id", id);
      } else {
        const { data, error } = await db.from("people").insert(row).select("id").single();
        if (error) throw error;
        id = data.id;
      }
      await saveLink("person", id!, p.id);
    }
    await indexItem({ source: "people", sourceId: id!, businessId: personal?.id ?? null, text: `${name} (${row.relationship ?? "family/friend"})${row.birthday ? `, birthday ${row.birthday}` : ""}\n${row.notes ?? ""}` });
    n++;
  }
  if (pages.length) await setState(cursorKey, { at: pages[pages.length - 1].last_edited_time });
  return n;
}

// ---- Push: what Haven knows that belongs in the knowledge base -------------------

async function upsertPage(kind: string, localId: string, ds: string, properties: Record<string, unknown>, children?: unknown[]) {
  const link = await linkFor(kind, localId);
  if (link) {
    await notion(`/pages/${link.notion_page_id}`, { method: "PATCH", body: { properties } });
    await saveLink(kind, localId, link.notion_page_id);
    return link.notion_page_id;
  }
  const page = await notion<{ id: string }>("/pages", { method: "POST", body: { parent: { type: "data_source_id", data_source_id: ds }, properties, children } });
  await saveLink(kind, localId, page.id);
  return page.id;
}

export async function pushLifeAdmin(dbs: NotionDbs): Promise<number> {
  const db = adminClient();
  const { data: rows } = await db.from("life_admin").select("*").order("updated_at", { ascending: true }).limit(200);
  const { data: links } = await db.from("notion_links").select("local_id, synced_at").eq("kind", "life_admin");
  const syncedAt = new Map((links ?? []).map((l) => [l.local_id, new Date(l.synced_at).getTime()]));
  let n = 0;
  for (const r of rows ?? []) {
    const s = syncedAt.get(r.id);
    if (s && new Date(r.updated_at).getTime() <= s) continue;
    const date = (d: string | null) => (d ? { date: { start: d } } : { date: null });
    await upsertPage("life_admin", r.id, dbs.life_admin.ds, {
      Name: { title: text(r.title) },
      Category: { select: { name: r.category } },
      Provider: { rich_text: text(r.provider ?? "") },
      "Renews on": date(r.renews_on),
      "Last done": date(r.last_done_on),
      "Kept in": { rich_text: text(r.kept_in ?? "") },
      Notes: { rich_text: text(redactSensitive(r.notes ?? "")) },
    });
    n++;
  }
  return n;
}

export async function pushMeetingNotes(dbs: NotionDbs): Promise<number> {
  const db = adminClient();
  const { data: rows } = await db.from("meeting_notes").select("id, title, meeting_at, doc_url, body_text, businesses(name)").order("meeting_at", { ascending: false }).limit(50);
  let n = 0;
  for (const r of rows ?? []) {
    if (await linkFor("meeting_note", r.id)) continue;
    const biz = (r.businesses as unknown as { name: string } | null)?.name;
    await upsertPage(
      "meeting_note",
      r.id,
      dbs.meetings.ds,
      {
        Name: { title: text(r.title ?? "Meeting") },
        Date: r.meeting_at ? { date: { start: r.meeting_at } } : { date: null },
        ...(biz ? { Business: { select: { name: biz } } } : {}),
        "Google Doc": { url: r.doc_url ?? null },
      },
      paragraphs(redactSensitive(r.body_text ?? "")),
    );
    n++;
  }
  return n;
}

/** Journal entries Nitya tells Martha in chat or voice also land in her Notion journal. */
export async function pushJournal(dbs: NotionDbs): Promise<number> {
  const db = adminClient();
  const { data: rows } = await db.from("journal_entries").select("id, title, body, mood, tags, written_at").neq("source", "notion").order("written_at", { ascending: false }).limit(50);
  let n = 0;
  for (const r of rows ?? []) {
    if (await linkFor("journal", r.id)) continue;
    await upsertPage(
      "journal",
      r.id,
      dbs.journal.ds,
      {
        Name: { title: text(r.title ?? r.body.split("\n")[0].slice(0, 80)) },
        Date: { date: { start: r.written_at } },
        ...(r.mood ? { Mood: { select: { name: String(r.mood) } } } : {}),
        Tags: { multi_select: (r.tags as string[]).map((name) => ({ name })) },
      },
      paragraphs(r.body),
    );
    n++;
  }
  return n;
}

/** Creates a weekly review page (used by the planning layer). */
export async function writeWeeklyReview(weekStart: string, title: string, body: string): Promise<string> {
  const dbs = await ensureNotion();
  return upsertPage("weekly_review", weekStart, dbs.reviews.ds, { Name: { title: text(title) }, Week: { date: { start: weekStart } } }, paragraphs(redactSensitive(body)));
}

/** Every 10 minutes from the connectors job; webhooks make it near-instant for edits. */
export async function runNotion(force = false): Promise<Record<string, unknown>> {
  if (!notionConfigured()) return { skipped: "not connected" };
  const last = await getState<{ at: number }>("notion.lastRun");
  if (!force && last && Date.now() - last.at < 9 * 60_000) return { skipped: "recent" };
  await setState("notion.lastRun", { at: Date.now() });
  const dbs = await ensureNotion();
  return {
    journalIn: await pullJournal(dbs),
    peopleIn: await pullPeople(dbs),
    lifeAdminOut: await pushLifeAdmin(dbs),
    meetingsOut: await pushMeetingNotes(dbs),
    journalOut: await pushJournal(dbs),
  };
}
