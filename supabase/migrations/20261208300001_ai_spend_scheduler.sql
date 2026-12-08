-- Daily Claude spend alert at 08:00 IST (02:30 UTC). Uses call_life_job from the life_jobs migration.
select cron.unschedule('haven-spend') where exists (select 1 from cron.job where jobname = 'haven-spend');
select cron.schedule('haven-spend', '30 2 * * *', $$ select public.call_life_job('spend') $$);
