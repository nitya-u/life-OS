-- Apple Health sync from the native app (12 Dec): daily steps, and weight / body fat from a smart scale.
alter table public.health_daily add column if not exists steps integer;

alter table public.body_metrics drop constraint if exists body_metrics_source_check;
alter table public.body_metrics add constraint body_metrics_source_check check (source in ('manual', 'chat', 'whoop', 'scan', 'apple'));
create unique index if not exists body_metrics_apple_day on public.body_metrics (measured_on) where source = 'apple';
