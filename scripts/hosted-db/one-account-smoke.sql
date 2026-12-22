-- READ-ONLY. Facts for the plan "prod-one-account" (Production 333 -> 341). Run it after the push, e.g. with the Supabase connector or `supabase db query --linked -f`.
-- Only SELECTs; no user data (counts and names only). One row, one jsonb column `facts`. Expected after the push: applied_migrations 341, latest_migration 20261221100001,
-- every *_rls value true, every grant_ok value true, the three triggers present, and confirmed-number / plan-event tables readable only through their functions.
with t(schema, name) as (values
  ('app', 'organization_confirmed_phones'), ('app', 'user_confirmed_phones'),
  ('public', 'subscription_plans'), ('public', 'plan_feature_groups'), ('public', 'plan_features'), ('public', 'plan_feature_values'),
  ('public', 'plan_page_versions'), ('public', 'plan_page_drafts'), ('public', 'plan_page_events')
), f(schema, name, anon_ok, user_ok, service_ok) as (values
  ('public', 'organization_name_set', false, true, false),
  ('public', 'plans_published', true, true, false),
  ('public', 'admin_plans', false, true, false),
  ('public', 'phone_verification_start_org', false, false, true)
)
select jsonb_build_object(
  'applied_migrations', (select count(*) from supabase_migrations.schema_migrations),
  'latest_migration', (select max(version) from supabase_migrations.schema_migrations),
  'new_tables', (select count(*) from t join pg_class c on c.relname = t.name and c.relnamespace = t.schema::regnamespace and c.relkind = 'r'),
  'tables_without_rls', (select coalesce(jsonb_agg(t.schema || '.' || t.name), '[]'::jsonb)
                          from t join pg_class c on c.relname = t.name and c.relnamespace = t.schema::regnamespace where not c.relrowsecurity),
  'triggers', (select coalesce(jsonb_agg(tgname order by tgname), '[]'::jsonb) from pg_trigger
                where not tgisinternal and tgname in ('organizations_name_language', 'tg_organization_confirmed_phone_duplicate', 'tg_user_confirmed_phone_duplicate')),
  'grant_ok', (select coalesce(jsonb_object_agg(f.name,
                 has_function_privilege('anon', p.oid, 'execute') = f.anon_ok
                 and has_function_privilege('authenticated', p.oid, 'execute') = f.user_ok
                 and has_function_privilege('service_role', p.oid, 'execute') = f.service_ok), '{}'::jsonb)
               from f join pg_proc p on p.proname = f.name and p.pronamespace = f.schema::regnamespace),
  'duplicate_audit_fn_public', (select has_function_privilege('authenticated', 'app.tg_confirmed_phone_duplicate()', 'execute')),
  'audit_phone_duplicate_rows', (select count(*) from public.audit_log where action = 'phone.duplicate_confirmed')
) as facts;
