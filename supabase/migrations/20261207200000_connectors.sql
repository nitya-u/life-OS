-- Haven connectors: ClickUp task sync, Whoop, Slack, Notion, Gemini meeting notes,
-- the personal documents vault, the Claude app (MCP) connector and voice.
-- Idempotent where it touches shared tables, so it can run before or after the
-- redesign migrations (20261207_1xxxxx).

-- ---------------------------------------------------------------------------
-- Providers
-- ---------------------------------------------------------------------------
alter table public.connected_accounts drop constraint if exists connected_accounts_provider_check;
alter table public.connected_accounts add constraint connected_accounts_provider_check
  check (provider in ('google', 'microsoft', 'slack', 'clickup', 'whoop', 'notion', 'mercury', 'zoho_books'));

-- Extra secrets per connection (Slack bot + user tokens, webhook secrets...). Encrypted by
-- the app before insert. Service role only, like account_tokens.
create table if not exists public.connector_secrets (
  account_id uuid not null references public.connected_accounts (id) on delete cascade,
  name text not null,
  value_enc text not null,
  updated_at timestamptz not null default now(),
  primary key (account_id, name)
);
alter table public.connector_secrets enable row level security;
revoke all on public.connector_secrets from authenticated, anon;

-- Small key/value state for connectors (webhook ids, cursors, Notion database ids).
create table if not exists public.connector_state (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.connector_state enable row level security;
revoke all on public.connector_state from authenticated, anon;

-- Webhook deliveries we've already handled (providers retry and duplicate).
create table if not exists public.webhook_events (
  provider text not null,
  event_id text not null,
  received_at timestamptz not null default now(),
  primary key (provider, event_id)
);
alter table public.webhook_events enable row level security;
revoke all on public.webhook_events from authenticated, anon;

-- ---------------------------------------------------------------------------
-- Tasks <-> ClickUp ("Nitya's Tasks" is the source of truth)
-- ---------------------------------------------------------------------------
alter table public.tasks add column if not exists category text;            -- Strategic / Operational / Growth
alter table public.tasks add column if not exists source text not null default 'haven';
alter table public.tasks add column if not exists external_id text;         -- ClickUp task id
alter table public.tasks add column if not exists external_url text;
alter table public.tasks add column if not exists clickup_list_id text;
alter table public.tasks add column if not exists assignee_clickup_id text;
alter table public.tasks add column if not exists synced_at timestamptz;
alter table public.tasks add column if not exists sync_error text;
create unique index if not exists tasks_external_id_key on public.tasks (external_id) where external_id is not null;

alter table public.people add column if not exists clickup_task_id text;   -- their Team Directory / Clients row
alter table public.people add column if not exists source text not null default 'manual';
create unique index if not exists people_clickup_user_key on public.people (clickup_user_id) where clickup_user_id is not null;
create unique index if not exists people_clickup_task_key on public.people (clickup_task_id) where clickup_task_id is not null;

-- ---------------------------------------------------------------------------
-- Slack and meeting notes as conversation sources
-- ---------------------------------------------------------------------------
alter table public.threads drop constraint if exists threads_source_check;
alter table public.threads add constraint threads_source_check
  check (source in ('gmail', 'outlook', 'slack', 'clickup', 'meeting', 'chat', 'manual'));

-- Slack messages Nitya approves before they go out as her.
create table if not exists public.outbound_messages (
  id uuid primary key default gen_random_uuid(),
  channel text not null check (channel in ('slack', 'email', 'whatsapp_link', 'clickup_comment')),
  account_id uuid references public.connected_accounts (id) on delete cascade,
  to_label text not null,          -- "Rahela Narmawala", "#general"
  target text not null,            -- Slack user/channel id, email address, ClickUp task id, phone
  thread_ref text,                 -- Slack thread_ts / email thread id
  body text not null,
  status text not null default 'draft' check (status in ('draft', 'approved', 'sent', 'failed', 'discarded')),
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create trigger outbound_messages_redact before insert or update on public.outbound_messages
  for each row execute function public.redact_columns('body');

-- Gemini "Notes by Gemini" docs from Google Meet, one row per doc.
create table if not exists public.meeting_notes (
  id uuid primary key default gen_random_uuid(),
  account_id uuid references public.connected_accounts (id) on delete cascade,
  drive_file_id text not null unique,
  title text not null,
  meeting_at timestamptz,
  doc_url text,
  calendar_event_id uuid references public.calendar_events (id) on delete set null,
  thread_id uuid references public.threads (id) on delete set null,
  business_id uuid references public.businesses (id) on delete set null,
  body_text text,
  modified_at timestamptz,
  created_at timestamptz not null default now()
);
create trigger meeting_notes_redact before insert or update on public.meeting_notes
  for each row execute function public.redact_columns('body_text');

-- ---------------------------------------------------------------------------
-- Whoop: extra daily fields (health_daily and workouts already exist)
-- ---------------------------------------------------------------------------
alter table public.health_daily add column if not exists sleep_need_hours real;
alter table public.health_daily add column if not exists respiratory_rate real;
alter table public.health_daily add column if not exists spo2_pct real;
alter table public.health_daily add column if not exists payload jsonb not null default '{}';
alter table public.workouts drop constraint if exists workouts_source_check;
alter table public.workouts add constraint workouts_source_check check (source in ('manual', 'whoop', 'chat'));
alter table public.workouts add column if not exists ended_at timestamptz;
alter table public.workouts add column if not exists sport text;

-- ---------------------------------------------------------------------------
-- Notion mirror: which Haven row lives on which Notion page
-- ---------------------------------------------------------------------------
create table if not exists public.notion_links (
  kind text not null,              -- journal, life_admin, meeting_note, person, weekly_review
  local_id text not null,
  notion_page_id text not null,
  synced_at timestamptz not null default now(),
  primary key (kind, local_id)
);
alter table public.notion_links enable row level security;
revoke all on public.notion_links from authenticated, anon;

-- ---------------------------------------------------------------------------
-- Personal documents vault (Nitya, 6 Dec 2026): government documents and numbers
-- such as passport and bank account numbers may be kept here, encrypted by the app
-- (AES-256-GCM, separate key VAULT_ENCRYPTION_KEY). Never passwords, PINs, CVVs or OTPs.
-- Service role only: the app decrypts after the owner unlocks the vault.
-- ---------------------------------------------------------------------------
create table if not exists public.vault_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'other'
    check (kind in ('passport', 'pan', 'aadhaar', 'driving_licence', 'voter_id', 'bank_account', 'insurance', 'vehicle', 'property', 'tax', 'other')),
  title text not null,             -- "Passport (Nitya)", "HDFC savings"
  holder text,                     -- "Nitya", "wife"
  number_enc text,                 -- encrypted number, if any
  number_hint text,                -- last 4 characters, for recognising it
  details_enc text,                -- encrypted free text (IFSC, issue place...)
  file_path text,                  -- storage bucket 'vault' (private)
  issued_on date,
  expires_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.vault_items enable row level security;
revoke all on public.vault_items from authenticated, anon;
create trigger vault_items_touch before update on public.vault_items
  for each row execute function public.touch_updated_at();

create table if not exists public.vault_access_log (
  id bigint generated always as identity primary key,
  item_id uuid references public.vault_items (id) on delete set null,
  action text not null,            -- reveal, download, create, delete
  via text not null,               -- app, chat, mcp, voice
  at timestamptz not null default now()
);
alter table public.vault_access_log enable row level security;
revoke all on public.vault_access_log from authenticated, anon;

insert into storage.buckets (id, name, public) values ('vault', 'vault', false)
  on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Claude app connector (MCP) OAuth: clients, codes, tokens (hashes only)
-- ---------------------------------------------------------------------------
create table if not exists public.mcp_clients (
  client_id text primary key,
  client_name text,
  redirect_uris text[] not null,
  created_at timestamptz not null default now()
);
create table if not exists public.mcp_auth_codes (
  code_hash text primary key,
  client_id text not null references public.mcp_clients (client_id) on delete cascade,
  redirect_uri text not null,
  code_challenge text not null,
  scope text,
  expires_at timestamptz not null,
  used boolean not null default false
);
create table if not exists public.mcp_tokens (
  token_hash text primary key,
  kind text not null check (kind in ('access', 'refresh')),
  client_id text not null references public.mcp_clients (client_id) on delete cascade,
  expires_at timestamptz not null,
  revoked boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.mcp_clients enable row level security;
alter table public.mcp_auth_codes enable row level security;
alter table public.mcp_tokens enable row level security;
revoke all on public.mcp_clients, public.mcp_auth_codes, public.mcp_tokens from authenticated, anon;

-- ---------------------------------------------------------------------------
-- Owner-readable tables get the same owner policy as the rest.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['outbound_messages', 'meeting_notes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists owner_all on public.%I', t);
    execute format(
      'create policy owner_all on public.%I for all to authenticated using (public.is_owner()) with check (public.is_owner())', t);
  end loop;
end $$;

grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant select, insert, update, delete on public.outbound_messages, public.meeting_notes to authenticated;
