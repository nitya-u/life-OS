-- Native iPhone app notifications (APNs): each paired device can register its push token.
alter table public.widget_devices
  add column if not exists apns_token text,
  add column if not exists apns_sandbox boolean not null default false;
