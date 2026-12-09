-- How long each Claude call took (audit, 9 Dec: cost was logged, speed was not).
alter table public.ai_usage add column if not exists ttfb_ms integer;
alter table public.ai_usage add column if not exists duration_ms integer;
