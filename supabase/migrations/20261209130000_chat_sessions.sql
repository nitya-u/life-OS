-- Audit item 5 (9 Dec): Martha's chat keeps the real turns of a conversation (including what she
-- looked up) on the server for a short while, instead of rebuilding it from the text on screen.
create table if not exists public.chat_sessions (
  id uuid primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  messages jsonb not null
);
create index if not exists chat_sessions_updated_idx on public.chat_sessions (updated_at);

alter table public.chat_sessions enable row level security; -- server-only: no policies
revoke all on public.chat_sessions from anon, authenticated;
grant select, insert, update, delete on public.chat_sessions to service_role;
