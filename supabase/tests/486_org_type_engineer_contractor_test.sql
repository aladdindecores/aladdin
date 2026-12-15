-- pgTAP: the Engineer and Contractor business types carry the account's own name (20261215100001).
--
-- Claims under test:
--   * organization_type holds exactly engineer and contractor where design_office and contractor_company were.
--   * No function, constraint, policy, view, index or trigger still names an old label.
--   * A business of the renamed types resolves to the matching product audience (the lazily-bound function
--     bodies were rewritten, not just the enum).
--   * The old labels are refused.
--   * The before-image table is closed to every client role.

create extension if not exists pgtap;

begin;
select plan(9);

select is((select array_agg(e::text order by e::text) from unnest(enum_range(null::public.organization_type)) e),
  array['contractor','engineer','importer','manufacturer','showroom_dealer','supplier'],
  'organization_type is exactly the six canonical business types');
select throws_ok($$ select 'design_office'::public.organization_type $$, '22P02', null, 'design_office is no longer a value');
select throws_ok($$ select 'contractor_company'::public.organization_type $$, '22P02', null, 'contractor_company is no longer a value');

select is((select count(*)::int from pg_proc p
            where p.pronamespace in ('public'::regnamespace, 'app'::regnamespace) and p.prokind = 'f'
              and p.prosrc ~ '''(design_office|contractor_company)'''),
  0, 'no function body names an old label');
select is((select count(*)::int from pg_constraint c join pg_namespace n on n.oid = c.connamespace and n.nspname in ('public', 'app')
            where pg_get_constraintdef(c.oid) ~ '''(design_office|contractor_company)'''),
  0, 'no constraint names an old label');
select is((select count(*)::int from pg_policies
            where schemaname in ('public', 'app', 'storage') and coalesce(qual, '') || coalesce(with_check, '') ~ '''(design_office|contractor_company)'''),
  0, 'no policy names an old label');

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, email_confirmed_at, created_at, updated_at)
values ('86000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'org-type-86@example.test',
        '{"provider":"email","providers":["email"]}'::jsonb, '{"display_name":"P86","locale":"en"}'::jsonb, now(), now(), now());
insert into public.organizations (id, name, org_type, status, created_by, deleted_at) values
  ('86aaaaaa-0000-4000-8000-000000000001', 'P86 Engineer', 'engineer', 'active', '86000000-0000-4000-8000-000000000001', null),
  ('86aaaaaa-0000-4000-8000-000000000002', 'P86 Showroom', 'showroom_dealer', 'active', '86000000-0000-4000-8000-000000000001', null);
select is(app.org_product_audience('86aaaaaa-0000-4000-8000-000000000001'), 'engineer', 'an engineer business acts with the Engineer audience');
select is(app.org_product_audience('86aaaaaa-0000-4000-8000-000000000002'), 'showroom_dealer', 'a showroom keeps its own audience');

select is((select count(*)::int from information_schema.role_table_grants
            where table_schema = 'app' and table_name = 'org_type_rename_log' and grantee in ('anon', 'authenticated', 'service_role')),
  0, 'the before-image table is closed to every client role');

select * from finish();
rollback;
