-- Life OS: semantic + keyword search across everything
--
-- One index table. Each captured or logged item writes one or more chunks here.
-- Embeddings: gte-small (384 dims), generated for free by the `embed` Edge Function.

create table public.search_chunks (
  id uuid primary key default gen_random_uuid(),
  source_table text not null check (source_table in
    ('messages', 'threads', 'tasks', 'journal_entries', 'meals', 'workouts',
     'life_admin', 'people', 'calendar_events', 'expenses')),
  source_id uuid not null,
  chunk_index smallint not null default 0,
  business_id uuid references public.businesses (id) on delete set null,
  occurred_at timestamptz,
  content text not null,
  content_tsv tsvector generated always as (to_tsvector('english', content)) stored,
  embedding extensions.vector(384),
  created_at timestamptz not null default now(),
  unique (source_table, source_id, chunk_index)
);
create index search_chunks_tsv_idx on public.search_chunks using gin (content_tsv);
create index search_chunks_embedding_idx on public.search_chunks
  using hnsw (embedding extensions.vector_cosine_ops);
create index search_chunks_occurred_idx on public.search_chunks (occurred_at desc);

alter table public.search_chunks enable row level security;
create policy owner_all on public.search_chunks for all to authenticated
  using (public.is_owner()) with check (public.is_owner());

create trigger search_chunks_redact before insert or update on public.search_chunks
  for each row execute function public.redact_columns('content');

-- Hybrid search: reciprocal-rank fusion of vector similarity and full-text rank.
-- Pass query_embedding = null for keyword-only search.
create or replace function public.search_everything(
  query_text text,
  query_embedding extensions.vector(384) default null,
  match_count int default 10,
  filter_business uuid default null,
  filter_tables text[] default null,
  since timestamptz default null
)
returns table (
  id uuid, source_table text, source_id uuid, business_id uuid,
  occurred_at timestamptz, content text, score double precision
)
language sql stable set search_path = public, extensions
as $$
  with base as (
    select * from public.search_chunks c
    where (filter_business is null or c.business_id = filter_business)
      and (filter_tables is null or c.source_table = any (filter_tables))
      and (since is null or c.occurred_at >= since)
  ),
  semantic as (
    select b.id, row_number() over (order by b.embedding <=> query_embedding) as rnk
    from base b
    where query_embedding is not null and b.embedding is not null
    order by b.embedding <=> query_embedding
    limit match_count * 4
  ),
  keyword as (
    select b.id,
      row_number() over (order by ts_rank_cd(b.content_tsv, websearch_to_tsquery('english', query_text)) desc) as rnk
    from base b
    where b.content_tsv @@ websearch_to_tsquery('english', query_text)
    limit match_count * 4
  ),
  fused as (
    select coalesce(s.id, k.id) as id,
      coalesce(1.0 / (60 + s.rnk), 0) + coalesce(1.0 / (60 + k.rnk), 0) as score
    from semantic s full outer join keyword k on s.id = k.id
  )
  select c.id, c.source_table, c.source_id, c.business_id, c.occurred_at, c.content, f.score
  from fused f join public.search_chunks c on c.id = f.id
  order by f.score desc
  limit match_count;
$$;

-- ---------------------------------------------------------------------------
-- Storage buckets (private) for meal photos and receipts.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('meal-photos', 'meal-photos', false), ('receipts', 'receipts', false)
on conflict (id) do nothing;

create policy owner_objects on storage.objects for all to authenticated
  using (bucket_id in ('meal-photos', 'receipts') and public.is_owner())
  with check (bucket_id in ('meal-photos', 'receipts') and public.is_owner());
