-- Newer Supabase projects don't grant table access to the API roles by default.
-- service_role (server code, jobs) gets full access; authenticated (Nitya in the
-- browser) gets DML, still filtered by RLS. anon gets nothing. account_tokens stays
-- service-role only.

grant usage on schema public to service_role, authenticated;

grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all on public.account_tokens from authenticated;
grant usage, select on all sequences in schema public to authenticated;

alter default privileges in schema public grant select, insert, update, delete on tables to service_role, authenticated;
alter default privileges in schema public grant usage, select on sequences to service_role, authenticated;
