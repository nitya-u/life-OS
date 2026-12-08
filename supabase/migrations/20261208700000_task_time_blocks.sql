-- Time-blocking tasks from the Week plan (8 Dec). Nitya sets the minutes he wants to give
-- each task; Haven finds free slots by priority and puts one calendar event per session on
-- the calendar of the task's business. Additive and idempotent.

alter table public.tasks add column if not exists planned_min integer; -- Nitya's own number (estimate_min is Martha's guess)

create table if not exists public.task_blocks (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  batch_id uuid not null,
  account_id uuid references public.connected_accounts (id) on delete set null,
  provider text not null check (provider in ('google', 'microsoft')),
  external_event_id text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists task_blocks_task_idx on public.task_blocks (task_id, starts_at);
create index if not exists task_blocks_range_idx on public.task_blocks (starts_at);
create index if not exists task_blocks_batch_idx on public.task_blocks (batch_id);

alter table public.task_blocks enable row level security;
drop policy if exists owner_all on public.task_blocks;
create policy owner_all on public.task_blocks for all to authenticated using (public.is_owner()) with check (public.is_owner());
grant select, insert, update, delete on public.task_blocks to service_role, authenticated;
