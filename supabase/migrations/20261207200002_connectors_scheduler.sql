-- Haven connectors (ClickUp, Gemini meeting notes, Whoop, Slack people, Notion) every 10 minutes.
-- Uses the same Vault secrets as the 5-minute mail sync (app_base_url, cron_secret). Idempotent.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule(jobid) from cron.job where jobname = 'haven-connectors';

select cron.schedule(
  'haven-connectors',
  '2-59/10 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'app_base_url') || '/api/jobs/connectors',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
  $$
);
