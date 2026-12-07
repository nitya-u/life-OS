-- Health coaching: fitness profile and goals, body measurements, progress photos,
-- water, Martha's workout/diet plans, weekly health reviews, and web push for nudges.
-- Additive only.

-- One row: Nitya's fitness goals and daily targets. Martha drafts it from old notes,
-- then confirms it with him (confirmed_at stays null until he has).
create table if not exists public.fitness_profile (
  id smallint primary key default 1 check (id = 1),
  goal_summary text,                  -- in his words: "visible abs by June, bench body weight"
  goal_type text check (goal_type in ('fat_loss', 'recomp', 'muscle_gain', 'performance', 'maintain')),
  target_weight_kg real,
  target_body_fat_pct real,
  target_date date,
  height_cm real,
  birth_year smallint,
  sex text default 'male',
  activity_note text,
  calories_kcal integer,
  protein_g integer,
  carbs_g integer,
  fat_g integer,
  water_ml integer not null default 3500,
  training_days jsonb not null default '{"gym": 4, "sport": 2}',
  diet_style text,                    -- vegetarian main meals, no fish ...
  constraints_note text,              -- injuries, no barbell squats ...
  water_reminders boolean not null default true,
  water_window jsonb not null default '{"from": "09:00", "to": "22:00", "every_min": 90}',
  confirmed_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.body_metrics (
  id uuid primary key default gen_random_uuid(),
  measured_on date not null,
  weight_kg real,
  body_fat_pct real,
  muscle_kg real,
  waist_cm real,
  source text not null default 'manual' check (source in ('manual', 'chat', 'whoop', 'scan')),
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists body_metrics_day_idx on public.body_metrics (measured_on desc);
create unique index if not exists body_metrics_whoop_day on public.body_metrics (measured_on) where source = 'whoop';

create table if not exists public.progress_photos (
  id uuid primary key default gen_random_uuid(),
  taken_on date not null,
  pose text not null default 'front' check (pose in ('front', 'side', 'back', 'other')),
  path text not null,                 -- storage: progress-photos/...
  weight_kg real,
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists progress_photos_day_idx on public.progress_photos (taken_on desc);

create table if not exists public.water_log (
  id uuid primary key default gen_random_uuid(),
  drank_at timestamptz not null default now(),
  ml integer not null check (ml > 0 and ml <= 3000),
  source text not null default 'app' check (source in ('app', 'chat', 'push', 'voice'))
);
create index if not exists water_log_at_idx on public.water_log (drank_at desc);

-- Martha's current workout and diet plans (markdown + structured days), versioned.
create table if not exists public.health_plans (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('workout', 'diet')),
  title text not null,
  body text not null,                 -- markdown, shown on the Health page
  days jsonb not null default '{}',   -- {"mon": "Push + abs A", ...} or meal slots
  reason text,                        -- why this version (what changed)
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists health_plans_one_active on public.health_plans (kind) where active;

create table if not exists public.health_reviews (
  week_start date primary key,
  summary text not null,              -- Martha's review, markdown
  suggestions jsonb not null default '[]',
  stats jsonb not null default '{}',
  created_at timestamptz not null default now()
);

-- Calories burned per day (Whoop cycle kilojoules), for intake vs burn.
alter table public.health_daily add column if not exists kcal_burned integer;
alter table public.meals add column if not exists fiber_g real;

-- Push subscriptions: which device, and when it was last used.
alter table public.push_subscriptions add column if not exists last_ok_at timestamptz;
alter table public.push_subscriptions add column if not exists failures smallint not null default 0;

do $$
declare t text;
begin
  foreach t in array array['fitness_profile', 'body_metrics', 'progress_photos', 'water_log', 'health_plans', 'health_reviews'] loop
    execute format('alter table public.%I enable row level security', t);
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'owner_all') then
      execute format('create policy owner_all on public.%I for all to authenticated using (public.is_owner()) with check (public.is_owner())', t);
    end if;
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- Private bucket for progress photos.
insert into storage.buckets (id, name, public) values ('progress-photos', 'progress-photos', false) on conflict (id) do nothing;
drop policy if exists progress_photos_owner on storage.objects;
create policy progress_photos_owner on storage.objects for all to authenticated
  using (bucket_id = 'progress-photos' and public.is_owner())
  with check (bucket_id = 'progress-photos' and public.is_owner());

-- Draft profile from Nitya's imported Obsidian notes (March 2026 scan, training and diet pages).
-- Not confirmed: Martha asks him about his goals and confirms before relying on it.
insert into public.fitness_profile (id, goal_summary, goal_type, target_body_fat_pct, height_cm, calories_kcal, protein_g, carbs_g, fat_g, water_ml, training_days, diet_style, constraints_note)
values (1,
  'From old notes (Mar 2026): lose stomach fat and build a muscular physique, visible abs; body fat 21% to 15%, then 12-14%; muscle 30 kg toward 32-34 kg; bench and squat at body weight, 15 clean pull-ups.',
  'recomp', 15, 175, 2250, 130, 260, 70, 3500, '{"gym": 4, "sport": 2}',
  'Vegetarian main meals (paneer, soya, dal, rajma, chole, besan, curd, whey). No fish. Avoid daily sweets.',
  'Minor left shoulder injury; past L5-S1 disc herniation: no barbell squats (leg press, hack squat, Bulgarian split squats instead). HIIT at most twice a week.')
on conflict (id) do nothing;

insert into public.body_metrics (measured_on, weight_kg, body_fat_pct, muscle_kg, source, notes)
select '2026-03-21', 68.9, 21.1, 30.0, 'scan', 'InBalance 300 scan: trunk fat 7.5 kg, BMR 1,545 kcal'
where not exists (select 1 from public.body_metrics where measured_on = '2026-03-21' and source = 'scan');
