-- Martha's routines (pg_cron + pg_net, same Vault secrets as the sync scheduler).
-- Times are UTC: 02:15 = 07:45 IST; Sunday 12:30 = 18:00 IST.
create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.call_life_job(job text)
returns void language sql security definer set search_path = '' as $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'app_base_url') || '/api/jobs/life?job=' || job,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 290000
  );
$$;
revoke all on function public.call_life_job(text) from public, anon, authenticated;

select cron.schedule('haven-triage', '5 */2 * * *', $$ select public.call_life_job('triage') $$);
select cron.schedule('haven-morning', '15 2 * * *', $$ select public.call_life_job('morning') $$);
select cron.schedule('haven-weekly', '30 12 * * 0', $$ select public.call_life_job('weekly') $$);
