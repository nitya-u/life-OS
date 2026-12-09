-- Audit item 2 (9 Dec): a silent trial of a cheap first pass on email. Haiku says whether a mail
-- needs a full read; the full read still always happens. This table records both verdicts so the
-- misses can be counted after a week. Nothing acts on it.
create table if not exists public.email_prescreen_shadow (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  thread_id uuid references public.threads (id) on delete cascade,
  message_id uuid,
  haiku_needs_read boolean not null,
  haiku_reason text,
  full_found boolean not null,
  full_tasks int not null default 0,
  full_updates int not null default 0,
  full_status text
);
create index if not exists email_prescreen_shadow_created_idx on public.email_prescreen_shadow (created_at desc);

alter table public.email_prescreen_shadow enable row level security; -- server-only: no policies
revoke all on public.email_prescreen_shadow from anon, authenticated;
grant select, insert on public.email_prescreen_shadow to service_role;
