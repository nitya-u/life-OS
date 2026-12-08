-- Task tracking fixes (8 Dec).
-- 1) Edits made in Haven that ClickUp hasn't seen yet, found in the database. The old code read an
--    arbitrary 200 of ~1,500 synced tasks and compared timestamps in JS, so most closes never reached ClickUp.
-- 2) Why a thread stopped being "waiting on your reply" (Martha saw a reply elsewhere, Nitya said so...).
-- Additive and idempotent.

create or replace function public.tasks_pending_push(max_rows int default 100)
returns table (id uuid, external_id text, title text, status text, priority int, due_at timestamptz)
language sql
stable
set search_path = public
as $$
  select t.id, t.external_id, t.title, t.status, t.priority::int, t.due_at
  from public.tasks t
  where t.external_id is not null
    and t.synced_at is not null
    and t.updated_at > t.synced_at + interval '2 seconds'
  order by t.updated_at asc
  limit greatest(1, least(max_rows, 500));
$$;

revoke all on function public.tasks_pending_push(int) from public, anon, authenticated;
grant execute on function public.tasks_pending_push(int) to service_role;


alter table public.threads add column if not exists reply_settled_at timestamptz;
alter table public.threads add column if not exists reply_settled_reason text;
create index if not exists threads_needs_reply_idx on public.threads (last_message_at desc) where status = 'needs_reply';
