-- Forward-fix "birthday-editable": restore what 20261217100001 changed.
-- NOT a down migration and NOT applied anywhere. Use only with the owner's explicit approval, on a hosted database, through the Supabase migration path
-- as a NEW migration (never the SQL Editor).
--   20261217100001  drops public.profile_set_birth_date(date) and puts the previous comment back on profile_set_birth_date_once(date).
-- No data is lost: a birthday saved or changed in the meantime stays in public.users.birth_date (it is just no longer editable through an RPC).
-- ORDER: when 20261218100001 (seller-description) is applied too, run its forward-fix (seller-description-restore-previous.sql) FIRST, and before that account-approval-restore-previous.sql when 20261218110001..130001 are applied.
-- SAFETY: RAISES (nothing is changed) after a later migration. Proved by CI (birthday-editable-apply-proof).
begin;

do $guard$
declare
  n bigint;
begin
  select count(*) into n from supabase_migrations.schema_migrations where version > '20261217100001' and version not in ('20261218100001', '20261218110001', '20261218120001', '20261218130001', '20261218140001');
  if n <> 0 then raise exception 'birthday-editable forward-fix refused: % later migration(s) are applied', n; end if;
end
$guard$;

drop function public.profile_set_birth_date(date);
comment on function public.profile_set_birth_date_once(date) is 'Sets public.users.birth_date only while it is still NULL.';

commit;
