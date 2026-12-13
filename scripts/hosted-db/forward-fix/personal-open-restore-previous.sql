-- Forward-fix "personal-open": undo 20261213100001_personal_projects.sql and 20261213100002_open_personal_registration.sql.
-- NOT a down migration and NOT applied anywhere. Use only with the owner's explicit approval, on a hosted database, through the Supabase migration path
-- as a NEW migration (never the SQL Editor). Closes Personal registration again (accounts already created stay), drops the two project RPCs, and drops
-- public.personal_projects ONLY while it is empty: saved projects are kept (still readable by their owner, no longer writable).
-- SAFETY: RAISES (nothing is changed) after a later migration. Idempotent. Proved by scripts/hosted-db/pdf-ceiling-scratch-proof.mjs.
begin;

do $guard$
declare
  n bigint;
begin
  select count(*) into n from supabase_migrations.schema_migrations where version > '20261213100002';
  if n <> 0 then raise exception 'personal-open forward-fix refused: % later migration(s) are applied', n; end if;
end
$guard$;

create or replace function app.coming_soon_account_types()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['end_consumer', 'contractor']::text[];  -- COMING_SOON_ACCOUNT_TYPES
$$;

drop function if exists public.personal_project_save(uuid, text, text, text, text);
drop function if exists public.personal_project_delete(uuid);

do $table$
begin
  if to_regclass('public.personal_projects') is not null then
    if not exists (select 1 from public.personal_projects) then
      drop table public.personal_projects;
    else
      raise notice 'personal_projects has rows: the table is kept';
    end if;
  end if;
end
$table$;

commit;
