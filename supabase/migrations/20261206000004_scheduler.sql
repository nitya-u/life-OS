-- Life OS: frequent background sync without a paid Vercel plan.
--
-- Vercel Hobby only allows daily cron jobs, so Supabase's pg_cron + pg_net call
-- the app's sync endpoint every 5 minutes instead. Gmail push (Pub/Sub) gives
-- near-real-time capture on top of this; this is the safety net.
--
-- Before running, store two secrets in Vault (Dashboard > Project Settings > Vault):
--   app_base_url   e.g. https://life-os.vercel.app
--   cron_secret    the same value as CRON_SECRET in Vercel
-- Then run this file. It is idempotent.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule(jobid) from cron.job where jobname = 'life-os-sync';

select cron.schedule(
  'life-os-sync',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'app_base_url') || '/api/jobs/sync',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
  $$
);
