-- Weekly money audit reminder, Monday 09:00 IST (03:30 UTC). Uses call_life_job from the life_jobs migration.
select cron.unschedule('haven-money-audit') where exists (select 1 from cron.job where jobname = 'haven-money-audit');
select cron.schedule('haven-money-audit', '30 3 * * 1', $$ select public.call_life_job('money') $$);
