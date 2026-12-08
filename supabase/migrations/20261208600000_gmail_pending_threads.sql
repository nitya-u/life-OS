-- Gmail threads a sync run didn't reach (overflow or quota). The next run does these first,
-- and the history cursor always moves forward, so a burst of mail can't stall an account.
alter table public.connected_accounts add column if not exists gmail_pending_threads text[] not null default '{}';
