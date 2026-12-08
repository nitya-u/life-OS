-- Task ranking: how far out a task lives, and what it is stuck on.
--   horizon: 'today' (must go out today, e.g. a client proposal), 'week' (normal),
--            'long' (multi-day or blocked, e.g. tax waiting on funds). NULL = Haven decides.
--   blocked_on: free text, e.g. 'funds', 'Sahil's numbers', 'client sign-off'.
alter table public.tasks add column if not exists horizon text check (horizon in ('today', 'week', 'long'));
alter table public.tasks add column if not exists blocked_on text;
alter table public.tasks add column if not exists horizon_set_at timestamptz;
