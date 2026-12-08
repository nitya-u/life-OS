-- Money that's booked only when it actually moves (Nitya, 8 Dec 2026).
--
-- * Fixed costs are a monthly checklist: nothing counts as spent until it's ticked as paid
--   (by Nitya, by Martha from a statement he approved, or in chat).
-- * Income counts only when it lands. Recurring income rows are just expectations.
-- * Four accounts: Nitya's, Aishu's, HUF, joint. Businesses pay the HUF; the HUF pays
--   Nitya's and Aishu's salaries, Rahela's salary and both SIPs. Aishu saves into joint;
--   the couple saves in the HUF.
-- * A weekly statement audit: upload a statement, Martha reads every line and suggests how
--   to book it, Nitya approves.
--
-- Additive and idempotent.

-- ---------------------------------------------------------------------------
-- Accounts (names and roles only, never account numbers)
-- ---------------------------------------------------------------------------
create table if not exists public.money_accounts (
  key text primary key check (key ~ '^[a-z0-9_]+$'),
  name text not null,
  holder text not null check (holder in ('nitya', 'partner', 'joint', 'huf')),
  bank text,
  role text,
  sort int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.money_accounts (key, name, holder, role, sort) values
  ('huf', 'HUF account', 'huf', 'All businesses pay in here. Pays Nitya''s and Aishu''s salaries, Rahela''s salary (businesses repay her share) and both SIPs. The couple''s savings stay here.', 1),
  ('nitya', 'Nitya''s account', 'nitya', 'Nitya''s salary from the HUF; his personal spending.', 2),
  ('aishu', 'Aishu''s account', 'partner', 'Aishu''s salary from the HUF, plus any income from her own business.', 3),
  ('joint', 'Joint account', 'joint', 'Whatever Aishu wants to save.', 4)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Fixed costs: which account pays, and whether it's really a personal cost
-- ---------------------------------------------------------------------------
alter table public.recurring_items add column if not exists account text references public.money_accounts (key) on delete set null;
-- false for money that passes through but isn't the household's own cost or income,
-- e.g. Rahela's salary (paid by the HUF, repaid by the businesses).
alter table public.recurring_items add column if not exists personal boolean not null default true;
alter table public.recurring_items add column if not exists due_day int check (due_day between 1 and 31);

-- One row per fixed cost per period it was paid.
create table if not exists public.fixed_payments (
  id uuid primary key default gen_random_uuid(),
  recurring_id uuid not null references public.recurring_items (id) on delete cascade,
  period date not null,              -- first day of the month the payment belongs to
  amount numeric(14, 2) not null,
  currency text not null default 'INR',
  paid_on date not null default ((now() at time zone 'Asia/Kolkata')::date),
  account text references public.money_accounts (key) on delete set null,
  source text not null default 'manual' check (source in ('manual', 'chat', 'statement')),
  prev_next_due date,                -- so undo can put a yearly cost's due date back
  notes text,
  created_at timestamptz not null default now(),
  unique (recurring_id, period)
);
create index if not exists fixed_payments_period_idx on public.fixed_payments (period);

-- ---------------------------------------------------------------------------
-- Income that actually landed
-- ---------------------------------------------------------------------------
create table if not exists public.income_receipts (
  id uuid primary key default gen_random_uuid(),
  received_on date not null default ((now() at time zone 'Asia/Kolkata')::date),
  amount numeric(14, 2) not null check (amount > 0),
  currency text not null default 'INR',
  account text references public.money_accounts (key) on delete set null,
  from_name text,                    -- "Social Sherpa", "HUF salary", "Aishu's business"
  -- income: new money into the family (business -> HUF, Aishu's business -> Aishu)
  -- transfer: moving between our own accounts (HUF -> Nitya salary, Aishu -> joint)
  -- reimbursement: businesses repaying the HUF for Rahela, not personal income
  kind text not null default 'income' check (kind in ('income', 'transfer', 'reimbursement', 'refund', 'interest', 'other')),
  recurring_id uuid references public.recurring_items (id) on delete set null,
  source text not null default 'manual' check (source in ('manual', 'chat', 'statement')),
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists income_receipts_received_idx on public.income_receipts (received_on desc);

alter table public.expenses add column if not exists account text references public.money_accounts (key) on delete set null;
alter table public.expenses drop constraint if exists expenses_source_check;
alter table public.expenses add constraint expenses_source_check check (source in ('chat', 'manual', 'mercury', 'zoho_books', 'statement'));

-- ---------------------------------------------------------------------------
-- Weekly statement audit
-- ---------------------------------------------------------------------------
create table if not exists public.statement_imports (
  id uuid primary key default gen_random_uuid(),
  account text references public.money_accounts (key) on delete set null,
  file_name text,
  file_path text,                    -- storage: statements/...
  period_start date,
  period_end date,
  status text not null default 'reading' check (status in ('reading', 'review', 'done', 'failed')),
  summary text,
  error text,
  created_at timestamptz not null default now()
);

create table if not exists public.statement_lines (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.statement_imports (id) on delete cascade,
  account text references public.money_accounts (key) on delete set null,
  txn_date date not null,
  description text not null,
  amount numeric(14, 2) not null check (amount > 0),
  direction text not null check (direction in ('debit', 'credit')),
  -- Martha's suggestion; Nitya approves or changes it
  book_as text not null default 'expense' check (book_as in ('expense', 'fixed', 'income', 'transfer', 'reimbursement', 'ignore')),
  category text,
  recurring_id uuid references public.recurring_items (id) on delete set null,
  counterparty text,
  reason text,
  status text not null default 'pending' check (status in ('pending', 'booked', 'ignored')),
  booked_table text,
  booked_id uuid,
  fingerprint text not null,         -- account|date|amount|direction|description, to skip repeats
  created_at timestamptz not null default now()
);
create unique index if not exists statement_lines_fingerprint_idx on public.statement_lines (fingerprint);
create index if not exists statement_lines_pending_idx on public.statement_lines (status, txn_date);

drop trigger if exists statement_lines_redact on public.statement_lines;
create trigger statement_lines_redact before insert or update on public.statement_lines
  for each row execute function public.redact_columns('description', 'counterparty', 'reason');
drop trigger if exists income_receipts_redact on public.income_receipts;
create trigger income_receipts_redact before insert or update on public.income_receipts
  for each row execute function public.redact_columns('from_name', 'notes');

insert into storage.buckets (id, name, public) values ('statements', 'statements', false) on conflict (id) do nothing;
drop policy if exists statements_owner on storage.objects;
create policy statements_owner on storage.objects for all to authenticated
  using (bucket_id = 'statements' and public.is_owner())
  with check (bucket_id = 'statements' and public.is_owner());

-- ---------------------------------------------------------------------------
-- Access: Nitya everything; Aishu sees her own, joint and household items
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['money_accounts', 'fixed_payments', 'income_receipts', 'statement_imports', 'statement_lines'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists owner_all on public.%I', t);
    execute format(
      'create policy owner_all on public.%I for all to authenticated using (public.is_owner()) with check (public.is_owner())', t);
  end loop;
end $$;

drop policy if exists partner_read on public.money_accounts;
create policy partner_read on public.money_accounts for select to authenticated using (public.is_partner());

drop policy if exists partner_money on public.fixed_payments;
create policy partner_money on public.fixed_payments for all to authenticated
  using (public.is_partner() and exists (select 1 from public.recurring_items r where r.id = recurring_id and r.owner in ('partner', 'joint')))
  with check (public.is_partner() and exists (select 1 from public.recurring_items r where r.id = recurring_id and r.owner in ('partner', 'joint')));

drop policy if exists partner_money on public.income_receipts;
create policy partner_money on public.income_receipts for all to authenticated
  using (public.is_partner() and account in ('aishu', 'joint'))
  with check (public.is_partner() and account in ('aishu', 'joint'));

grant select, insert, update, delete on public.money_accounts, public.fixed_payments, public.income_receipts,
  public.statement_imports, public.statement_lines to service_role, authenticated;

-- ---------------------------------------------------------------------------
-- Data, as Nitya described it on 8 Dec
-- ---------------------------------------------------------------------------
-- SIPs come straight out of the HUF.
update public.recurring_items set account = 'huf' where kind = 'expense' and name = 'SIP' and account is null;
-- Monthly drawings are an expectation, not money received: it now goes to the HUF and he
-- draws what he needs.
update public.recurring_items
  set account = 'huf', notes = coalesce(notes, 'Expected only. Counted when it actually lands.')
  where kind = 'income' and name = 'Drawings from Social Sherpa' and account is null;
-- Due days already known from Notion.
update public.recurring_items set due_day = 7 where name = 'Home loan EMI (HDFC)' and due_day is null;
update public.recurring_items set due_day = 3 where name like 'Mercedes GL350 car loan EMI%' and due_day is null;
