-- Life OS: Microsoft 365 (Outlook mail + calendar) capture, for prospicience.in.

alter table public.connected_accounts drop constraint connected_accounts_provider_check;
alter table public.connected_accounts add constraint connected_accounts_provider_check
  check (provider in ('google', 'microsoft', 'slack', 'clickup', 'whoop', 'mercury', 'zoho_books'));

-- A shared mailbox (e.g. contact@) has no login of its own: it is read with the
-- tokens of the person who has access to it.
alter table public.connected_accounts
  add column token_account_id uuid references public.connected_accounts (id) on delete cascade,
  add column mailbox_type text not null default 'user' check (mailbox_type in ('user', 'shared')),
  -- Outlook: delta links per folder, e.g. {"inbox": "https://graph...", "sentitems": "..."}
  add column ms_delta jsonb not null default '{}',
  -- Outlook push: Graph subscription ids and when they lapse
  add column ms_subscriptions jsonb not null default '[]',
  add column ms_client_state text;

alter table public.threads drop constraint threads_source_check;
alter table public.threads add constraint threads_source_check
  check (source in ('gmail', 'outlook', 'slack', 'clickup', 'chat', 'manual'));

-- calendars.google_calendar_id doubles as the provider's calendar id.
alter table public.calendars rename column google_calendar_id to external_calendar_id;
alter table public.calendar_events rename column google_event_id to external_event_id;
