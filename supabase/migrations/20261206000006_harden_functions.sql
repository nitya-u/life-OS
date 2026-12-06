-- is_owner() only returns a boolean, but nobody signed out needs it.
-- Signed-in users keep EXECUTE because every RLS policy calls it.
revoke execute on function public.is_owner() from public, anon;
grant execute on function public.is_owner() to authenticated;
-- Search is only called by the server (service role) or the signed-in owner.
revoke execute on function public.search_everything(text, extensions.vector, int, uuid, text[], timestamptz) from public, anon;
