-- Audit items 13 and 14 (9 Dec): the safety-net sync runs every 15 minutes instead of every 5
-- (Gmail still arrives at once through push), and run logs are kept for 14 days.

select cron.alter_job(job_id := (select jobid from cron.job where jobname = 'life-os-sync'), schedule := '*/15 * * * *');

create index if not exists sync_runs_started_at_idx on public.sync_runs (started_at);

select cron.schedule(
  'haven-log-retention',
  '40 21 * * *', -- 03:10 IST
  $$
    delete from public.sync_runs where started_at < now() - interval '14 days';
    delete from cron.job_run_details where end_time < now() - interval '14 days';
  $$
);
