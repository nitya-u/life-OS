-- Martha reads the whole Notion workspace (Nitya, 7 Dec 2026): one row per Notion page with
-- its plain text, chunked into search_chunks so search_memory finds it. The Documents
-- database (ID and account numbers) is never indexed.

create table if not exists public.notion_pages (
  id uuid primary key default gen_random_uuid(),
  notion_id text not null unique,
  title text not null default '',
  url text,
  parent_id text,
  last_edited timestamptz,
  content text not null default '',
  seen_at timestamptz not null default now(),
  indexed_at timestamptz not null default now()
);
create index if not exists notion_pages_title_idx on public.notion_pages using gin (to_tsvector('english', title));

alter table public.notion_pages enable row level security;
create policy owner_all on public.notion_pages for all to authenticated
  using (public.is_owner()) with check (public.is_owner());
grant select, insert, update, delete on public.notion_pages to service_role;
grant select on public.notion_pages to authenticated;

create trigger notion_pages_redact before insert or update on public.notion_pages
  for each row execute function public.redact_columns('content');

alter table public.search_chunks drop constraint if exists search_chunks_source_table_check;
alter table public.search_chunks add constraint search_chunks_source_table_check check (source_table in
  ('messages', 'threads', 'tasks', 'journal_entries', 'meals', 'workouts',
   'life_admin', 'people', 'calendar_events', 'expenses', 'notion_pages'));
