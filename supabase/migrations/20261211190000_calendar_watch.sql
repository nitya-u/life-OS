-- Google Calendar push (11 Dec): one notification channel per included calendar, renewed before it lapses.
alter table public.calendars
  add column if not exists watch_channel_id text,
  add column if not exists watch_resource_id text,
  add column if not exists watch_token text,
  add column if not exists watch_expires_at timestamptz;

create unique index if not exists calendars_watch_channel_idx on public.calendars (watch_channel_id) where watch_channel_id is not null;
