-- Haven redesign (7 Dec 2026): goals, weekly planning, Martha's learned notes,
-- delegation suggestions, personal money, quick notes, and the shared household
-- (Nitya + partner). Additive only; safe to re-run.

-- ---------------------------------------------------------------------------
-- Partner access (Nitya's wife). Owner keeps full access everywhere; the partner
-- only reaches household tables, through the policies at the bottom.
-- ---------------------------------------------------------------------------
create table if not exists public.household_members (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  name text not null,
  role text not null default 'partner' check (role in ('owner', 'partner')),
  user_id uuid unique references auth.users (id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create or replace function public.is_partner()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.household_members
    where user_id = auth.uid() and role = 'partner' and active
  );
$$;

-- ---------------------------------------------------------------------------
-- Goals: compass, life areas, quarterly quests
-- ---------------------------------------------------------------------------
create table if not exists public.life_compass (
  id smallint primary key default 1 check (id = 1),
  values_text text,            -- what matters, in Nitya's words
  future_sketch text,          -- 5-10 year picture
  this_year text,              -- what a great year looks like
  income_target_monthly numeric(14, 2),
  income_currency text not null default 'INR',
  onboarding_step text not null default 'not_started',  -- not_started | in_progress | done
  updated_at timestamptz not null default now()
);
insert into public.life_compass (id) values (1) on conflict do nothing;

create table if not exists public.life_areas (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  name text not null,
  kind text not null check (kind in ('business', 'health', 'family', 'personal', 'money')),
  business_id uuid references public.businesses (id) on delete cascade,
  status text check (status in ('green', 'amber', 'red')),
  status_note text,
  target_hours_week real,       -- from the ideal week
  sort smallint not null default 50,
  updated_at timestamptz not null default now()
);
insert into public.life_areas (slug, name, kind, business_id, sort)
select b.slug, b.name, 'business', b.id, 10
from public.businesses b where b.slug <> 'personal'
on conflict (slug) do nothing;
insert into public.life_areas (slug, name, kind, sort) values
  ('health', 'Health and fitness', 'health', 60),
  ('family', 'Family', 'family', 70),
  ('money', 'Money', 'money', 80),
  ('personal', 'Personal', 'personal', 90)
on conflict (slug) do nothing;

create table if not exists public.quests (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  area_id uuid references public.life_areas (id) on delete set null,
  lane text not null default 'goal' check (lane in ('team', 'goal', 'fitness', 'family', 'admin')),
  why text,
  goal text,                    -- the measurable outcome
  plan jsonb not null default '[]',   -- [{step, done}]
  system text,                  -- the weekly habit that carries it
  weekly_hours real,
  metric text,
  progress smallint not null default 0 check (progress between 0 and 100),
  quarter text,                 -- "2027-Q1"
  starts_on date,
  ends_on date,
  status text not null default 'active' check (status in ('active', 'paused', 'done', 'dropped')),
  raises_income boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists quests_touch on public.quests;
create trigger quests_touch before update on public.quests for each row execute function public.touch_updated_at();

-- Businesses: Nitya's priority order and current focus (recalibrated by talking to Martha).
alter table public.businesses add column if not exists priority smallint;
alter table public.businesses add column if not exists focus text;
alter table public.businesses add column if not exists status text check (status in ('green', 'amber', 'red'));

-- Tasks: lane, quest, income. category/source/external_id come from the ClickUp sync migration.
alter table public.tasks add column if not exists category text;
alter table public.tasks add column if not exists lane text check (lane in ('team', 'goal', 'fitness', 'family', 'admin'));
alter table public.tasks add column if not exists quest_id uuid references public.quests (id) on delete set null;
alter table public.tasks add column if not exists income_estimate numeric(14, 2);
alter table public.tasks add column if not exists blocking_others boolean not null default false;
alter table public.tasks add column if not exists waiting_since timestamptz;
alter table public.tasks add column if not exists estimate_min integer;
alter table public.tasks add column if not exists classified_at timestamptz;
alter table public.tasks add column if not exists requested_by_partner boolean not null default false;

-- ---------------------------------------------------------------------------
-- Weekly plans
-- ---------------------------------------------------------------------------
create table if not exists public.week_plans (
  id uuid primary key default gen_random_uuid(),
  week_start date not null,           -- Monday, IST
  version integer not null default 1,
  status text not null default 'draft' check (status in ('draft', 'approved', 'superseded')),
  summary text,                        -- Martha's note to Nitya about the week
  balance jsonb not null default '{}', -- {team: hours, goal: hours, ...}
  inputs jsonb not null default '{}',  -- what the draft was based on (counts)
  created_by text not null default 'martha' check (created_by in ('martha', 'me')),
  approved_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists week_plans_week_idx on public.week_plans (week_start desc, version desc);

create table if not exists public.plan_blocks (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.week_plans (id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  lane text not null check (lane in ('team', 'goal', 'fitness', 'family', 'admin')),
  title text not null,
  task_ids uuid[] not null default '{}',
  quest_id uuid references public.quests (id) on delete set null,
  reason text,
  outcome text check (outcome in ('kept', 'moved', 'skipped')),
  google_event_id text,
  created_at timestamptz not null default now()
);
create index if not exists plan_blocks_plan_idx on public.plan_blocks (plan_id, starts_at);

-- ---------------------------------------------------------------------------
-- What Martha knows: habits, the meaning behind Nitya's words, preferences,
-- patterns she observed, and changing scenarios ("context").
-- ---------------------------------------------------------------------------
create table if not exists public.martha_notes (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('habit', 'meaning', 'preference', 'person', 'pattern', 'context', 'goal')),
  body text not null,
  example text,                -- e.g. what was said on a call
  source text not null default 'taught' check (source in ('taught', 'observed', 'onboarding')),
  person_id uuid references public.people (id) on delete set null,
  business_id uuid references public.businesses (id) on delete set null,
  confidence real not null default 1,
  active boolean not null default true,
  valid_until date,            -- for temporary context ("investor week")
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists martha_notes_touch on public.martha_notes;
create trigger martha_notes_touch before update on public.martha_notes for each row execute function public.touch_updated_at();

create table if not exists public.delegation_suggestions (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  person_id uuid references public.people (id) on delete set null,
  reason text not null,
  minutes_saved integer,
  confidence real,
  status text not null default 'suggested' check (status in ('suggested', 'accepted', 'dismissed')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique (task_id)
);

create table if not exists public.briefs (
  day date primary key,
  body jsonb not null,          -- {headline, waiting:[...], focus, protect:[...], note}
  created_at timestamptz not null default now()
);

create table if not exists public.quick_notes (
  id uuid primary key default gen_random_uuid(),
  body text not null,
  business_id uuid references public.businesses (id) on delete set null,
  tags text[] not null default '{}',
  source text not null default 'app' check (source in ('app', 'chat', 'voice', 'partner')),
  notion_page_id text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Personal money (Nitya + partner, not company books)
-- ---------------------------------------------------------------------------
alter table public.expenses add column if not exists paid_by text not null default 'nitya' check (paid_by in ('nitya', 'partner', 'joint'));
alter table public.expenses add column if not exists household boolean not null default true;
alter table public.expenses add column if not exists logged_by uuid references auth.users (id) on delete set null;

create table if not exists public.recurring_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null check (kind in ('expense', 'income')),
  amount numeric(14, 2) not null,
  currency text not null default 'INR',
  cadence text not null default 'monthly' check (cadence in ('weekly', 'monthly', 'quarterly', 'yearly')),
  category text,
  owner text not null default 'joint' check (owner in ('nitya', 'partner', 'joint')),
  next_due date,
  source text not null default 'manual' check (source in ('manual', 'detected', 'partner')),
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.investments (
  id uuid primary key default gen_random_uuid(),
  name text not null,           -- "Index fund SIP", never an account number
  kind text not null default 'other' check (kind in ('equity', 'mutual_fund', 'fixed_income', 'real_estate', 'gold', 'cash', 'retirement', 'crypto', 'other')),
  institution text,
  value numeric(14, 2) not null,
  currency text not null default 'INR',
  monthly_contribution numeric(14, 2),
  owner text not null default 'joint' check (owner in ('nitya', 'partner', 'joint')),
  as_of date not null default current_date,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.money_goals (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  target numeric(14, 2) not null,
  saved numeric(14, 2) not null default 0,
  currency text not null default 'INR',
  target_date date,
  owner text not null default 'joint' check (owner in ('nitya', 'partner', 'joint')),
  created_at timestamptz not null default now()
);

-- Household records shared with the partner (home insurance etc.). Uses life_admin.
alter table public.life_admin add column if not exists shared boolean not null default false;
alter table public.life_admin add column if not exists premium numeric(14, 2);
alter table public.life_admin add column if not exists added_by uuid references auth.users (id) on delete set null;

-- Requests from the partner for Martha: tasks for Nitya, notes, questions.
create table if not exists public.partner_requests (
  id uuid primary key default gen_random_uuid(),
  from_user uuid references auth.users (id) on delete set null,
  body text not null,
  kind text not null default 'task' check (kind in ('task', 'note', 'question', 'plan')),
  status text not null default 'new' check (status in ('new', 'accepted', 'done', 'declined')),
  task_id uuid references public.tasks (id) on delete set null,
  due_on date,
  response text,               -- Martha's or Nitya's reply, visible to the partner
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists partner_requests_touch on public.partner_requests;
create trigger partner_requests_touch before update on public.partner_requests for each row execute function public.touch_updated_at();

-- Redaction triggers on new free-text columns (same guardrail as week 1).
drop trigger if exists martha_notes_redact on public.martha_notes;
create trigger martha_notes_redact before insert or update on public.martha_notes
  for each row execute function public.redact_columns('body', 'example');
drop trigger if exists quick_notes_redact on public.quick_notes;
create trigger quick_notes_redact before insert or update on public.quick_notes
  for each row execute function public.redact_columns('body');
drop trigger if exists partner_requests_redact on public.partner_requests;
create trigger partner_requests_redact before insert or update on public.partner_requests
  for each row execute function public.redact_columns('body', 'response');
drop trigger if exists investments_redact on public.investments;
create trigger investments_redact before insert or update on public.investments
  for each row execute function public.redact_columns('name', 'notes');

-- ---------------------------------------------------------------------------
-- RLS: owner everywhere; partner on household tables only.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'household_members', 'life_compass', 'life_areas', 'quests', 'week_plans', 'plan_blocks',
    'martha_notes', 'delegation_suggestions', 'briefs', 'quick_notes', 'recurring_items',
    'investments', 'money_goals', 'partner_requests'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists owner_all on public.%I', t);
    execute format(
      'create policy owner_all on public.%I for all to authenticated using (public.is_owner()) with check (public.is_owner())', t);
  end loop;
end $$;

drop policy if exists partner_self on public.household_members;
create policy partner_self on public.household_members for select to authenticated
  using (public.is_partner());

drop policy if exists partner_household on public.expenses;
create policy partner_household on public.expenses for all to authenticated
  using (public.is_partner() and household and business_id is null)
  with check (public.is_partner() and household and business_id is null);

drop policy if exists partner_shared on public.life_admin;
create policy partner_shared on public.life_admin for all to authenticated
  using (public.is_partner() and shared) with check (public.is_partner() and shared);

drop policy if exists partner_money on public.recurring_items;
create policy partner_money on public.recurring_items for all to authenticated
  using (public.is_partner() and owner in ('partner', 'joint'))
  with check (public.is_partner() and owner in ('partner', 'joint'));

drop policy if exists partner_money on public.investments;
create policy partner_money on public.investments for all to authenticated
  using (public.is_partner() and owner in ('partner', 'joint'))
  with check (public.is_partner() and owner in ('partner', 'joint'));

drop policy if exists partner_money on public.money_goals;
create policy partner_money on public.money_goals for all to authenticated
  using (public.is_partner() and owner in ('partner', 'joint'))
  with check (public.is_partner() and owner in ('partner', 'joint'));

drop policy if exists partner_own on public.partner_requests;
create policy partner_own on public.partner_requests for all to authenticated
  using (public.is_partner() and from_user = auth.uid())
  with check (public.is_partner() and from_user = auth.uid());

grant select, insert, update, delete on all tables in schema public to service_role, authenticated;
revoke all on public.account_tokens from authenticated;
