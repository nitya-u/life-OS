-- How a task got closed, so Nitya can see (and undo) what Martha closed on her own.
alter table public.tasks add column if not exists closed_by text check (closed_by in ('me', 'martha', 'chat'));
alter table public.tasks add column if not exists closed_reason text;
alter table public.tasks add column if not exists reconciled_at timestamptz;
create index if not exists tasks_martha_closed_idx on public.tasks (completed_at desc) where closed_by = 'martha';
