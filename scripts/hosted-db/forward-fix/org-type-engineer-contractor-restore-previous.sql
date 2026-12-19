-- Forward-fix "org-type-engineer-contractor": restore what 20261216090001_org_type_engineer_contractor.sql changed.
-- NOT a down migration and NOT applied anywhere. Use only with the owner's explicit approval, on a hosted database, through the Supabase migration path
-- as a NEW migration (never the SQL Editor). Renames the two organization_type labels back and restores every rewritten function and CHECK constraint from
-- the before-image the migration kept in app.org_type_rename_log.
-- The four migrations of PR #456 (20261216100001 .. 20261216130001) are known not to touch any object this restores, so they do not block it; any other later migration does.
-- When both are needed run profile-addresses-restore-previous.sql FIRST.
-- SAFETY: RAISES (nothing is changed) after a later migration, or when the migration moved any TEXT value (those cannot be told from the persona audiences
-- of the same name afterwards, so they are restored from the fresh backup instead). Proved by CI (org-type-apply-proof) when that proof is added; until then
-- verified by review only.
begin;

do $guard$
declare
  n bigint;
begin
  select count(*) into n from supabase_migrations.schema_migrations where version > '20261216090001' and version not in ('20261216100001', '20261216110001', '20261216120001', '20261216130001', '20261217100001', '20261218100001', '20261218110001', '20261218120001', '20261218130001', '20261218140001');
  if n <> 0 then raise exception 'org-type-engineer-contractor forward-fix refused: % later migration(s) are applied', n; end if;
  if to_regclass('app.org_type_rename_log') is null then raise exception 'org-type-engineer-contractor forward-fix refused: no before-image (app.org_type_rename_log)'; end if;
  select count(*) into n from app.org_type_rename_log where kind = 'text_values';
  if n <> 0 then raise exception 'org-type-engineer-contractor forward-fix refused: the migration moved text values (%); restore them from the backup', n; end if;
end
$guard$;

-- The labels first, so the restored bodies and constraints parse against the old names.
alter type public.organization_type rename value 'engineer' to 'design_office';
alter type public.organization_type rename value 'contractor' to 'contractor_company';

do $restore$
declare
  r record;
begin
  for r in select object, before from app.org_type_rename_log where kind = 'function' loop
    execute r.before;
  end loop;
  for r in select regexp_replace(object, '\.[^.]*$', '') as rel, regexp_replace(object, '^.*\.', '') as name, before
             from app.org_type_rename_log where kind = 'constraint' loop
    execute format('alter table %s drop constraint %I', r.rel, r.name);
    execute format('alter table %s add constraint %I %s', r.rel, r.name, r.before);
  end loop;
end
$restore$;

-- The two organization-kind rows of the offer audience catalogue.
insert into public.offer_audience_types (code, kind, feed_ready, sort_order) values
  ('design_office',      'organization', true,  50),
  ('contractor_company', 'organization', true,  70)
on conflict do nothing;

drop table app.org_type_rename_log;

commit;
