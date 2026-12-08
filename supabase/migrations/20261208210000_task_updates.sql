-- The latest word from whoever has a delegated task (a ClickUp comment), so Nitya sees the
-- report-back in Haven without opening ClickUp. Additive and idempotent.
alter table public.tasks add column if not exists last_update_text text;
alter table public.tasks add column if not exists last_update_by text;
alter table public.tasks add column if not exists last_update_at timestamptz;
