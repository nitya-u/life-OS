-- Extraction claims a thread's pending messages ('processing') so two overlapping runs can't
-- turn the same email into two tasks. extracted_at doubles as the claim time.
alter table public.messages drop constraint messages_extraction_status_check;
alter table public.messages add constraint messages_extraction_status_check
  check (extraction_status in ('pending', 'processing', 'skipped', 'done', 'failed'));

-- Reminders and follow-ups from other threads update an existing task instead of creating a new one.
alter table public.tasks add column if not exists related_thread_ids uuid[] not null default '{}';
