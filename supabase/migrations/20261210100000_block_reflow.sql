-- Martha's blocks follow the calendar (10 Dec): when a meeting lands on a planned block or a
-- time-blocked task, the scheduler moves it to the nearest free slot, or parks it when nothing fits.
alter table public.plan_blocks add column if not exists parked boolean not null default false;
alter table public.plan_blocks add column if not exists moved_at timestamptz;
alter table public.plan_blocks add column if not exists moved_note text;
alter table public.task_blocks add column if not exists moved_at timestamptz;
