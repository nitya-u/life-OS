-- Email drafts carry their own recipient list, so a reply in a chain goes to
-- everyone on it (reply-all) and Nitya can add or drop people before sending.
-- Null means "work it out from the thread when sending" (older drafts).
alter table public.outbound_messages add column if not exists to_emails text[];
alter table public.outbound_messages add column if not exists cc_emails text[];
