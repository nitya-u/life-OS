-- Life OS: core schema (Week 1)
-- Single-owner system. Every table is readable/writable only by the owner
-- (rows in app_owner) and by the service role used by background jobs.
--
-- SECURITY RULE: government ID numbers, insurance policy numbers, bank account
-- numbers and passwords never live in this database. See 20261206000002_guardrails.sql.

create extension if not exists vector with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------------------
-- Owner + helpers
-- ---------------------------------------------------------------------------
create table public.app_owner (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create or replace function public.is_owner()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.app_owner where user_id = auth.uid());
$$;

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create table public.settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
insert into public.settings (key, value) values
  ('timezone', '"Asia/Calcutta"'),
  ('workout', '{"preferred_window": ["06:30", "08:30"], "min_minutes": 45, "protect": true}');

-- ---------------------------------------------------------------------------
-- Businesses and people
-- ---------------------------------------------------------------------------
create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  name text not null,
  color text,
  domains text[] not null default '{}',
  description text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
-- 'personal' is always there so life tasks have a home.
insert into public.businesses (slug, name, description) values
  ('personal', 'Personal', 'Life admin, health, family, personal finance');

create table public.people (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  emails text[] not null default '{}',
  slack_user_id text,
  clickup_user_id text,
  business_id uuid references public.businesses (id) on delete set null,
  role text,                       -- "Ops lead", "Designer", "Client (Acme)"
  is_team boolean not null default false,
  can_delegate_to boolean not null default false,
  strengths text,                  -- what to route to them; used by the brain
  notes text,
  created_at timestamptz not null default now()
);
create index people_emails_idx on public.people using gin (emails);

-- ---------------------------------------------------------------------------
-- Connected accounts (one row per Google account / Slack workspace / ...)
-- ---------------------------------------------------------------------------
create table public.connected_accounts (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('google', 'slack', 'clickup', 'whoop', 'mercury', 'zoho_books')),
  external_account_id text not null,          -- e.g. the Google email address
  display_name text,
  business_id uuid references public.businesses (id) on delete set null,
  scopes text[] not null default '{}',
  status text not null default 'active' check (status in ('active', 'needs_reauth', 'paused')),
  -- Gmail sync cursor
  gmail_history_id text,
  gmail_watch_expires_at timestamptz,
  send_as text[] not null default '{}',       -- aliases that count as "me"
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  unique (provider, external_account_id)
);

-- OAuth tokens, encrypted by the app (AES-256-GCM) before they get here.
-- RLS is on with NO policies: only the service role can read this table.
create table public.account_tokens (
  account_id uuid primary key references public.connected_accounts (id) on delete cascade,
  refresh_token_enc text not null,
  access_token_enc text,
  access_token_expires_at timestamptz,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Captured communication
-- ---------------------------------------------------------------------------
create table public.threads (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('gmail', 'slack', 'clickup', 'chat', 'manual')),
  account_id uuid references public.connected_accounts (id) on delete cascade,
  external_id text not null,
  subject text,
  business_id uuid references public.businesses (id) on delete set null,
  participants jsonb not null default '[]',   -- [{name, email}]
  is_bulk boolean not null default false,     -- newsletters / notifications
  status text not null default 'open' check (status in ('open', 'needs_reply', 'waiting', 'fyi', 'done')),
  summary text,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source, account_id, external_id)
);
create index threads_last_message_idx on public.threads (last_message_at desc);
create trigger threads_touch before update on public.threads
  for each row execute function public.touch_updated_at();

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.threads (id) on delete cascade,
  external_id text not null,
  direction text not null check (direction in ('inbound', 'outbound')),
  from_email text,
  from_name text,
  to_emails text[] not null default '{}',
  cc_emails text[] not null default '{}',
  sent_at timestamptz not null,
  snippet text,
  body_text text,                 -- redacted plain text, quoted history stripped
  labels text[] not null default '{}',
  extraction_status text not null default 'pending'
    check (extraction_status in ('pending', 'skipped', 'done', 'failed')),
  extracted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (thread_id, external_id)
);
create index messages_pending_idx on public.messages (sent_at) where extraction_status = 'pending';

create table public.reply_drafts (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.threads (id) on delete cascade,
  account_id uuid references public.connected_accounts (id) on delete cascade,
  body text not null,
  status text not null default 'draft' check (status in ('draft', 'approved', 'sent', 'discarded')),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

-- ---------------------------------------------------------------------------
-- Tasks
-- ---------------------------------------------------------------------------
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  details text,
  business_id uuid references public.businesses (id) on delete set null,
  status text not null default 'inbox'
    check (status in ('inbox', 'todo', 'doing', 'waiting', 'done', 'dropped')),
  priority smallint not null default 3 check (priority between 1 and 4),  -- 1 = urgent
  due_at timestamptz,
  owner text not null default 'me' check (owner in ('me', 'delegate', 'someone_else')),
  assignee_id uuid references public.people (id) on delete set null,
  suggested_delegate_id uuid references public.people (id) on delete set null,
  delegate_reason text,
  source_thread_id uuid references public.threads (id) on delete set null,
  source_message_id uuid references public.messages (id) on delete set null,
  source_quote text,
  confidence real,
  created_by text not null default 'me' check (created_by in ('me', 'brain')),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tasks_open_idx on public.tasks (status, priority, due_at)
  where status not in ('done', 'dropped');
create trigger tasks_touch before update on public.tasks
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Calendar
-- ---------------------------------------------------------------------------
create table public.calendars (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.connected_accounts (id) on delete cascade,
  google_calendar_id text not null,
  summary text,
  is_primary boolean not null default false,
  included boolean not null default true,
  sync_token text,
  unique (account_id, google_calendar_id)
);

create table public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  calendar_id uuid not null references public.calendars (id) on delete cascade,
  google_event_id text not null,
  title text,
  starts_at timestamptz,
  ends_at timestamptz,
  all_day boolean not null default false,
  location text,
  attendees jsonb not null default '[]',
  status text,                      -- confirmed / tentative / cancelled
  kind text not null default 'meeting' check (kind in ('meeting', 'workout', 'focus', 'personal', 'other')),
  business_id uuid references public.businesses (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (calendar_id, google_event_id)
);
create index calendar_events_range_idx on public.calendar_events (starts_at, ends_at);

-- ---------------------------------------------------------------------------
-- Health
-- ---------------------------------------------------------------------------
create table public.health_daily (
  day date primary key,
  recovery_pct smallint,
  hrv_ms real,
  resting_hr smallint,
  sleep_hours real,
  sleep_performance_pct smallint,
  day_strain real,
  source text not null default 'whoop',
  updated_at timestamptz not null default now()
);

create table public.workouts (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null,
  duration_min integer,
  kind text,                       -- strength, run, yoga ...
  strain real,
  avg_hr smallint,
  calories integer,
  source text not null default 'manual' check (source in ('manual', 'whoop', 'chat')),
  external_id text unique,
  notes text,
  created_at timestamptz not null default now()
);

create table public.meals (
  id uuid primary key default gen_random_uuid(),
  eaten_at timestamptz not null default now(),
  description text not null,
  photo_path text,                 -- storage: meal-photos/...
  est_calories integer,
  protein_g real,
  carbs_g real,
  fat_g real,
  source text not null default 'chat' check (source in ('chat', 'photo', 'manual')),
  notes text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Journal
-- ---------------------------------------------------------------------------
create table public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  written_at timestamptz not null default now(),
  body text not null,
  mood smallint check (mood between 1 and 5),
  tags text[] not null default '{}',
  source text not null default 'chat' check (source in ('chat', 'voice', 'manual')),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Money
-- ---------------------------------------------------------------------------
create table public.finance_snapshots (
  id uuid primary key default gen_random_uuid(),
  taken_at timestamptz not null default now(),
  source text not null check (source in ('mercury', 'zoho_books', 'manual')),
  business_id uuid references public.businesses (id) on delete set null,  -- null = personal
  account_label text not null,     -- "Mercury Checking", never an account number
  balance numeric(14, 2),
  currency text not null default 'USD',
  receivables numeric(14, 2),
  payables numeric(14, 2),
  payload jsonb not null default '{}'
);
create index finance_snapshots_taken_idx on public.finance_snapshots (taken_at desc);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  spent_at timestamptz not null default now(),
  amount numeric(14, 2) not null,
  currency text not null default 'INR',
  merchant text,
  category text,
  business_id uuid references public.businesses (id) on delete set null,
  receipt_path text,               -- storage: receipts/...
  source text not null default 'chat' check (source in ('chat', 'manual', 'mercury', 'zoho_books')),
  notes text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Life admin: WHERE things are kept and WHEN they renew. Never the numbers.
-- ---------------------------------------------------------------------------
create table public.life_admin (
  id uuid primary key default gen_random_uuid(),
  title text not null,             -- "Car insurance", "Front tyres replaced"
  category text not null default 'other'
    check (category in ('vehicle', 'insurance', 'home', 'health', 'legal', 'identity', 'subscription', 'tax', 'other')),
  provider text,                   -- "HDFC Ergo"
  kept_in text,                    -- "1Password > Insurance > Car"
  last_done_on date,
  renews_on date,
  remind_days_before integer not null default 30,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger life_admin_touch before update on public.life_admin
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Push + job bookkeeping
-- ---------------------------------------------------------------------------
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  endpoint text not null unique,
  keys jsonb not null,
  user_agent text,
  created_at timestamptz not null default now()
);

create table public.sync_runs (
  id bigint generated always as identity primary key,
  job text not null,
  account_id uuid references public.connected_accounts (id) on delete cascade,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean,
  detail jsonb
);

-- ---------------------------------------------------------------------------
-- Row level security: owner only. Service role bypasses RLS.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'app_owner', 'settings', 'businesses', 'people', 'connected_accounts',
    'threads', 'messages', 'reply_drafts', 'tasks', 'calendars', 'calendar_events',
    'health_daily', 'workouts', 'meals', 'journal_entries', 'finance_snapshots',
    'expenses', 'life_admin', 'push_subscriptions', 'sync_runs'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy owner_all on public.%I for all to authenticated using (public.is_owner()) with check (public.is_owner())',
      t);
  end loop;
end $$;

-- Tokens: RLS on, no policy at all.
alter table public.account_tokens enable row level security;
