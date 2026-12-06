// Applies supabase/migrations to an in-memory Postgres (PGlite + pgvector)
// with small stand-ins for Supabase's auth/storage schemas, then checks the
// redaction trigger, RLS wiring and hybrid search. Run: npm run test:db
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { vector } from "@electric-sql/pglite-pgvector";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const db = new PGlite({ extensions: { vector, pg_trgm } });

await db.exec(`
  create schema extensions; create schema auth; create schema storage;
  create role authenticated; create role anon; create role service_role;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql as
    $$ select nullif(current_setting('request.jwt.uid', true), '')::uuid $$;
  create table storage.buckets (id text primary key, name text, public boolean);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text);
`);

const dir = path.join(root, "supabase/migrations");
for (const f of fs.readdirSync(dir).sort()) {
  if (f.includes("scheduler") || f.includes("life_jobs")) continue; // needs pg_cron/pg_net/vault, Supabase-only
  await db.exec(fs.readFileSync(path.join(dir, f), "utf8"));
  console.log("applied", f);
}

const cases = JSON.parse(fs.readFileSync(path.join(root, "tests/redaction-cases.json"), "utf8"));
for (const [input, expected] of cases) {
  const { rows } = await db.query("select public.redact_sensitive($1) as r", [input]);
  assert.equal(rows[0].r, expected, `SQL redaction of ${JSON.stringify(input)}`);
}
console.log(`redaction: ${cases.length} cases match the TypeScript version`);

await db.exec(`insert into public.life_admin (title, kept_in, notes)
  values ('Car insurance', '1Password > Car', 'policy number HDF/123/4567, renews in March')`);
const la = await db.query("select notes from public.life_admin");
assert.equal(la.rows[0].notes, "policy number [REDACTED], renews in March");
console.log("trigger: life_admin notes redacted on insert");

const noPolicy = await db.query(
  "select count(*)::int as n from pg_policies where tablename = 'account_tokens'");
assert.equal(noPolicy.rows[0].n, 0);
const missingRls = await db.query(`
  select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`);
assert.deepEqual(missingRls.rows, [], "every public table has RLS on");
console.log("rls: on for every table; account_tokens has no policies (service role only)");

const vec = (x) => `array_fill(${x}::real, array[384])::extensions.vector`;
await db.exec(`insert into public.search_chunks (source_table, source_id, content, embedding) values
  ('messages', gen_random_uuid(), 'Client asked about pricing for the retainer next month', ${vec(0.1)}),
  ('journal_entries', gen_random_uuid(), 'Felt great after the morning run', ${vec(-0.2)})`);
const hybrid = await db.query(
  `select source_table from public.search_everything('pricing retainer', ${vec(0.1)}, 5)`);
assert.equal(hybrid.rows[0].source_table, "messages");
const keyword = await db.query(`select source_table from public.search_everything('morning run')`);
assert.deepEqual(keyword.rows.map((r) => r.source_table), ["journal_entries"]);
console.log("search: hybrid and keyword-only both rank correctly");
console.log("all database checks passed");
