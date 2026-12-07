-- Needs pg_cron + call_life_job (20261207100100_life_jobs.sql).
-- Health nudges (water reminders) every 30 minutes; the job decides whether to send.
select cron.unschedule('haven-health') where exists (select 1 from cron.job where jobname = 'haven-health');
select cron.schedule('haven-health', '*/30 * * * *', $$ select public.call_life_job('health') $$);
