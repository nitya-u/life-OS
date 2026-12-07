import "server-only";
import { adminClient } from "./supabase/admin";
import { redactSensitive } from "./redact";
import { env } from "./env";

type ChunkSource =
  | "messages" | "threads" | "tasks" | "journal_entries" | "meals" | "workouts"
  | "life_admin" | "people" | "calendar_events" | "expenses" | "notion_pages";

/** ~1,600 characters keeps each chunk inside gte-small's 512-token window. */
export function chunkText(text: string, size = 1600, overlap = 200): string[] {
  const clean = text.trim();
  if (clean.length <= size) return clean ? [clean] : [];
  const chunks: string[] = [];
  for (let start = 0; start < clean.length; start += size - overlap) {
    chunks.push(clean.slice(start, start + size));
    if (start + size >= clean.length) break;
  }
  return chunks;
}

/** Writes (or replaces) the search chunks for one item. Embeddings are filled in later by embedPending(). */
export async function indexItem(opts: {
  source: ChunkSource;
  sourceId: string;
  text: string;
  businessId?: string | null;
  occurredAt?: string | Date | null;
}) {
  const db = adminClient();
  const chunks = chunkText(redactSensitive(opts.text));
  await db.from("search_chunks").delete().eq("source_table", opts.source).eq("source_id", opts.sourceId);
  if (chunks.length === 0) return;
  const { error } = await db.from("search_chunks").insert(
    chunks.map((content, i) => ({
      source_table: opts.source,
      source_id: opts.sourceId,
      chunk_index: i,
      business_id: opts.businessId ?? null,
      occurred_at: opts.occurredAt ? new Date(opts.occurredAt).toISOString() : null,
      content,
    })),
  );
  if (error) throw error;
}

export async function embed(inputs: string[]): Promise<number[][]> {
  const res = await fetch(`${env.supabaseUrl()}/functions/v1/embed`, {
    method: "POST",
    headers: {
      // Secret keys go on `apikey` only; the function checks them itself.
      apikey: env.supabaseSecretKey(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ inputs }),
  });
  if (!res.ok) throw new Error(`embed function failed: ${res.status} ${await res.text()}`);
  return ((await res.json()) as { embeddings: number[][] }).embeddings;
}

/** Fills in missing embeddings in small batches (edge functions have a ~2s CPU limit), for up to about two minutes per run. */
export async function embedPending(batchSize = 4, budgetMs = 120_000): Promise<number> {
  const started = Date.now();
  let total = 0;
  while (Date.now() - started < budgetMs) {
    const n = await embedBatch(batchSize);
    total += n;
    if (n < batchSize) break;
  }
  return total;
}

async function embedBatch(limit: number): Promise<number> {
  const db = adminClient();
  const { data, error } = await db
    .from("search_chunks")
    .select("id, content")
    .is("embedding", null)
    .order("created_at", { ascending: true })
    .limit(limit);
  if (error) throw error;
  if (!data?.length) return 0;
  let vectors: number[][];
  try {
    vectors = await embed(data.map((d) => d.content));
  } catch {
    // The edge function runs out of CPU on several long chunks at once (546
    // WORKER_RESOURCE_LIMIT): retry one at a time, then a shortened copy.
    vectors = [];
    for (const d of data) {
      try {
        vectors.push((await embed([d.content]))[0]);
      } catch {
        vectors.push((await embed([d.content.slice(0, 700)]))[0]);
      }
    }
  }
  await Promise.all(
    data.map((d, i) =>
      db.from("search_chunks").update({ embedding: JSON.stringify(vectors[i]) }).eq("id", d.id),
    ),
  );
  return data.length;
}

export async function searchEverything(query: string, opts: { limit?: number; businessId?: string; tables?: string[] } = {}) {
  const db = adminClient();
  let queryEmbedding: string | null = null;
  try {
    queryEmbedding = JSON.stringify((await embed([query]))[0]);
  } catch {
    // Fall back to keyword-only search if the embed function is unavailable.
  }
  const { data, error } = await db.rpc("search_everything", {
    query_text: query,
    query_embedding: queryEmbedding,
    match_count: opts.limit ?? 8,
    filter_business: opts.businessId ?? null,
    filter_tables: opts.tables ?? null,
  });
  if (error) throw error;
  return data as { source_table: string; source_id: string; content: string; occurred_at: string | null; score: number }[];
}
