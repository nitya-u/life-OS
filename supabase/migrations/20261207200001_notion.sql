-- Notion is the knowledge base (Nitya, 6 Dec 2026): journal and family/friends live there.
-- Entries written in Notion are mirrored here so Martha can search and reason over them.
alter table public.journal_entries drop constraint if exists journal_entries_source_check;
alter table public.journal_entries add constraint journal_entries_source_check
  check (source in ('chat', 'voice', 'manual', 'notion'));
alter table public.journal_entries add column if not exists title text;
alter table public.journal_entries add column if not exists updated_at timestamptz not null default now();

alter table public.people add column if not exists relationship text;   -- "Wife", "Mother", "College friend"
alter table public.people add column if not exists birthday date;
alter table public.people add column if not exists phone text;
