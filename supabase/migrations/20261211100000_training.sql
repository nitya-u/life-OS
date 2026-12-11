-- Training mode (11 Dec): live gym sessions with sets logged as they happen,
-- so Haven can track progression per exercise and per body part.

create table if not exists public.training_sessions (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  status text not null default 'active' check (status in ('active', 'done', 'abandoned')),
  title text,                      -- e.g. "Back + biceps" from the plan
  plan_day text,                   -- mon..sun
  current_exercise text,           -- what he's on now
  set_started_at timestamptz,      -- a set is running
  rest_started_at timestamptz,     -- resting since
  notes text,
  summary jsonb,                   -- written on finish: volume, PRs, muscles
  workout_id uuid references public.workouts(id) on delete set null, -- the Whoop workout it matches
  created_at timestamptz not null default now()
);
-- Only one live session at a time.
create unique index if not exists training_sessions_one_active on public.training_sessions ((true)) where status = 'active';
create index if not exists training_sessions_started on public.training_sessions (started_at desc);

create table if not exists public.training_sets (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.training_sessions(id) on delete cascade,
  exercise text not null,          -- as shown, e.g. "Lat pulldown"
  exercise_key text not null,      -- normalised, e.g. "lat-pulldown"
  muscles text[] not null default '{}', -- primary muscle groups worked
  reps smallint,
  weight_kg numeric(6, 2),         -- per dumbbell for dumbbell lifts; 0 for bodyweight
  seconds smallint,                -- timed holds (plank)
  side text,                       -- left / right for one-sided sets
  rpe numeric(3, 1),
  started_at timestamptz,
  ended_at timestamptz,
  rest_before_s integer,           -- rest taken before this set
  note text,
  source text not null default 'app',
  created_at timestamptz not null default now()
);
create index if not exists training_sets_session on public.training_sets (session_id, created_at);
create index if not exists training_sets_exercise on public.training_sets (exercise_key, created_at desc);
create index if not exists training_sets_created on public.training_sets (created_at desc);

do $$
declare t text;
begin
  foreach t in array array['training_sessions', 'training_sets'] loop
    execute format('alter table public.%I enable row level security', t);
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'owner_all') then
      execute format('create policy owner_all on public.%I for all to authenticated using (public.is_owner()) with check (public.is_owner())', t);
    end if;
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- Water reminders every 45 minutes instead of 90 (the old default; Nitya never set it himself).
update public.fitness_profile
  set water_window = jsonb_set(water_window, '{every_min}', '45'::jsonb)
  where coalesce((water_window->>'every_min')::int, 90) >= 90;
