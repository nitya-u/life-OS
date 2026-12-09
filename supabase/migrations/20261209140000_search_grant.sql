-- Search could only be run by the database owner, so every server-side search failed with
-- "permission denied for function search_everything" (found 9 Dec). The server role may run it.
grant execute on function public.search_everything(text, extensions.vector, int, uuid, text[], timestamptz) to service_role;
