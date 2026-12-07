-- Passkeys (Face ID / Touch ID / Windows Hello) that unlock the vault in the app.
create table if not exists public.passkeys (
  id uuid primary key default gen_random_uuid(),
  credential_id text not null unique,
  public_key text not null,          -- base64url COSE key
  counter bigint not null default 0,
  transports text[] not null default '{}',
  label text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
alter table public.passkeys enable row level security;
-- Server-only: no policies for app users; the service role reads it.
grant select, insert, update, delete on public.passkeys to service_role;
