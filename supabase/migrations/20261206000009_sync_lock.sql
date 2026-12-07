-- One sync per account at a time: the connect callback, Gmail push and the 5-minute cron
-- can all fire together, which raced on message inserts and burned Gmail's per-user quota.
alter table public.connected_accounts add column if not exists sync_locked_until timestamptz;
