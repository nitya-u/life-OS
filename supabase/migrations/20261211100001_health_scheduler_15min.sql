-- Needs pg_cron + call_life_job. Water reminders (11 Dec, Nitya: "more aggressively"):
-- check every 15 minutes instead of 30; the job still decides whether to send.
select cron.unschedule('haven-health') where exists (select 1 from cron.job where jobname = 'haven-health');
select cron.schedule('haven-health', '*/15 * * * *', $$ select public.call_life_job('health') $$);
