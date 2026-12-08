-- Claude API spend tracking (8 Dec). Every Claude call Haven makes is logged with its token
-- counts and a cost worked out from list prices; a daily job sends Nitya the total.
-- Additive and idempotent.

create table if not exists public.ai_usage (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  feature text not null default 'other',
  model text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cache_read_tokens int not null default 0,
  cache_write_5m_tokens int not null default 0,
  cache_write_1h_tokens int not null default 0,
  web_searches int not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  request_id text
);
create index if not exists ai_usage_created_idx on public.ai_usage (created_at desc);

alter table public.ai_usage enable row level security; -- server-only: no policies
revoke all on public.ai_usage from anon, authenticated;
grant select, insert on public.ai_usage to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Spend per feature between two instants.
create or replace function public.ai_spend_by_feature(p_from timestamptz, p_to timestamptz)
returns table (feature text, calls bigint, cost_usd numeric)
language sql
stable
set search_path = public
as $$
  select u.feature, count(*), coalesce(sum(u.cost_usd), 0)
  from public.ai_usage u
  where u.created_at >= p_from and u.created_at < p_to
  group by u.feature
  order by 3 desc;
$$;
revoke all on function public.ai_spend_by_feature(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.ai_spend_by_feature(timestamptz, timestamptz) to service_role;

