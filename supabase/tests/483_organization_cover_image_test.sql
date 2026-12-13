-- pgTAP: showroom cover picture (20261213120001_organization_cover_image.sql)
--   A. SHAPE   - the four RPCs are authenticated-only; the public reference is service-role only; the guard has no client grant.
--   B. FLOW    - a manager requests, confirms and removes a cover; a non-manager is refused; the kind guard keeps a cover out of
--                the logo pointer; the public reference answers only for a ready cover of an enabled seller.
-- Fixtures (seed-pilot): showroom A 9c000000-...001 (owner 70000001), showroom B 91000005-...005 (owner 71000005).
create extension if not exists pgtap;

begin;
select plan(11);

select set_config('t.a', '9c000000-cccc-4ccc-8ccc-000000000001', true);
select set_config('app.marketplace_seller_write', 'on', true);
insert into public.marketplace_seller_accounts (organization_id, status, approved_at)
values (current_setting('t.a')::uuid, 'approved', now())
on conflict (organization_id) do update set status = 'approved', approved_at = now();
select set_config('app.marketplace_seller_write', 'off', true);
update public.organizations set slug = 'cover-showroom-a' where id = current_setting('t.a')::uuid;

select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('organization_cover_request_upload', 'organization_cover_confirm_upload', 'organization_cover_remove', 'organization_cover_current')
             and p.prosecdef and exists (select 1 from unnest(p.proconfig) c where c = 'search_path=""')
             and has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')), 4,
  'A1. the four cover RPCs are SECURITY DEFINER, empty search_path, authenticated only');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = 'marketplace_public_seller_cover_ref'
             and has_function_privilege('service_role', p.oid, 'execute')
             and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')), 1,
  'A2. the public cover reference is service-role only');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'app' and p.proname = 'organizations_media_kind_guard'
             and not has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')), 1,
  'A3. the kind guard has no client grant');

-- a manager of A requests and confirms a cover
set local role authenticated;
set local request.jwt.claims = '{"sub":"70000001-0000-4000-8000-000000000001","role":"authenticated"}';
select set_config('t.key', public.organization_cover_request_upload(current_setting('t.a')::uuid, 'image/jpeg'), true);
select is((select kind from public.organization_images where object_key = current_setting('t.key')), 'cover', 'B1. the pending row is a cover');
reset role;
select is((select count(*)::int from public.marketplace_public_seller_cover_ref('cover-showroom-a')), 0, 'B2. a pending cover is never public');
-- synthetic media receipt: app.require_verified_media refuses a 'ready' object without one
insert into public.media_storage_locations (namespace, object_key, owner_user_id, organization_id, provider, content_type, size_bytes, sha256, verified_at)
values ('organization', current_setting('t.key'), '70000001-0000-4000-8000-000000000001', current_setting('t.a')::uuid, 'supabase', 'image/jpeg', 100, repeat('a', 64), now());

set local role authenticated;
set local request.jwt.claims = '{"sub":"70000001-0000-4000-8000-000000000001","role":"authenticated"}';
select public.organization_cover_confirm_upload(current_setting('t.key'));
select is(public.organization_cover_current(current_setting('t.a')::uuid), current_setting('t.key'), 'B3. a member reads the current cover key');
reset role;
select is((select content_type from public.marketplace_public_seller_cover_ref('cover-showroom-a')), 'image/jpeg', 'B4. a ready cover of an enabled seller is public');

-- the guard: a cover row can never be the logo, and an update may not point a cover at another organization's row
select throws_ok(format('update public.organizations set logo_media_id = %L where id = %L',
  (select id from public.organization_images where object_key = current_setting('t.key')), current_setting('t.a')), '22023', null,
  'B5. a cover image cannot become the logo');

-- a non-manager (the owner of showroom B) is refused
set local role authenticated;
set local request.jwt.claims = '{"sub":"71000005-0000-4000-8000-000000000005","role":"authenticated"}';
select throws_ok(format('select public.organization_cover_request_upload(%L, %L)', current_setting('t.a'), 'image/png'), '42501', null, 'B6. another organization cannot ask for an upload');
select is(public.organization_cover_current(current_setting('t.a')::uuid), null, 'B7. ...nor read the cover');
reset role;

-- removing it
set local role authenticated;
set local request.jwt.claims = '{"sub":"70000001-0000-4000-8000-000000000001","role":"authenticated"}';
select public.organization_cover_remove(current_setting('t.a')::uuid);
reset role;
select is((select count(*)::int from public.marketplace_public_seller_cover_ref('cover-showroom-a')), 0, 'B8. a removed cover is no longer public');

select * from finish();
rollback;
