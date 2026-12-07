-- iPhone app + widgets: one row per paired device. The token itself is never stored, only its hash.
create table if not exists public.widget_devices (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'iPhone',
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz
);
alter table public.widget_devices enable row level security;
-- Server-only: no policies for app users; the service role reads it.
grant select, insert, update, delete on public.widget_devices to service_role;
