-- ===========================================================================
-- Open Personal Account (end_consumer) self-service registration (owner request 2026-12-13).
--
-- Removes 'end_consumer' from the one database list of closed account types. It
-- must equal the frontend comingSoon set (coming-soon-parity.test.ts).
--
-- Rollback: restore array['end_consumer', 'contractor'].
-- ===========================================================================
create or replace function app.coming_soon_account_types()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['contractor']::text[];  -- COMING_SOON_ACCOUNT_TYPES
$$;
