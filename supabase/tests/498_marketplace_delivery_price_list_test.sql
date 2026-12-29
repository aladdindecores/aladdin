-- pgTAP: the Marketplace delivery price list (ADR-0046 stage 2; 20261228100001).
--
--   A. SHAPE     the switch is off; version 1 is seeded; table and helpers are closed; the three permissions.
--   B. ZONE      which prices apply to a place.
--   C. SIZE      which size an order is priced at.
--   D. DOCUMENT  a wrong value is refused by its path.
--   E. SAVE      who, stale, equal, reason, history by path, append-only.
--
-- Fixtures (seed): 55555555 (Administrator), 11111111 (made Super Admin HERE), 70000001 (not an admin).
create extension if not exists pgtap;

begin;
select no_plan();

update auth.users set email_confirmed_at = now()
  where id in ('11111111-1111-4111-8111-111111111111', '55555555-5555-4555-8555-555555555555', '70000001-0000-4000-8000-000000000001');
insert into public.admin_role_assignments (user_id, role_id, scope_type, assigned_by)
select '11111111-1111-4111-8111-111111111111', r.id, 'platform', '55555555-5555-4555-8555-555555555555'
from public.admin_roles r where r.key = 'super_admin';

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;
create function pg_temp.back() returns void language plpgsql as $$ begin reset role; end; $$;
select set_config('t.s', (select settings::text from public.marketplace_delivery_price_versions where version = 1), true);
create function pg_temp.s() returns jsonb language sql stable as $$ select current_setting('t.s')::jsonb $$;

-- A. SHAPE
select is(app.marketplace_central_payment_on(), false, 'the switch starts off');
select is((select version from app.marketplace_delivery_prices_current()), 1, 'version 1 is seeded');
select is((select count(*)::int from jsonb_object_keys(pg_temp.s() -> 'governorates')), 27, 'every governorate has a zone');
select is((select count(*)::int from jsonb_object_keys(pg_temp.s() -> 'types')), (select count(*)::int from public.marketplace_product_types), 'every product type has a size');
select is(pg_temp.s() #>> '{platform_offer,on}', 'false', 'the Aladdin offer starts off');
select is(pg_temp.s() ->> 'fast_by', 'aladdin', 'fast starts with the Aladdin courier only');
select ok(not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) r(role)
   where has_table_privilege(r.role, 'public.marketplace_delivery_price_versions', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')), 'no client role touches the table');
select is((select relrowsecurity from pg_class where oid = 'public.marketplace_delivery_price_versions'::regclass), true, 'RLS is on');
select ok(not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) r(role) cross join pg_proc p
   where p.pronamespace = 'app'::regnamespace and p.proname in ('marketplace_central_payment_on', 'marketplace_whole_number', 'marketplace_delivery_row_error',
     'marketplace_delivery_prices_check', 'marketplace_delivery_prices_current', 'marketplace_delivery_zone_key', 'marketplace_delivery_zone',
     'marketplace_delivery_size', 'marketplace_delivery_prices_leaves')
     and has_function_privilege(r.role, p.oid, 'EXECUTE')), 'the helpers are closed');
select ok(not has_function_privilege('anon', 'public.admin_marketplace_delivery_prices()', 'EXECUTE')
      and not has_function_privilege('anon', 'public.admin_marketplace_delivery_prices_save(jsonb,integer,text)', 'EXECUTE'), 'anon executes no admin function');
select is((select string_agg(rp.permission_key || ':' || r.key, ' ' order by rp.permission_key, r.key)
             from public.admin_role_permissions rp join public.admin_roles r on r.id = rp.role_id where rp.permission_key like 'marketplace\_delivery.%'),
  'marketplace_delivery.deliver:administrator marketplace_delivery.deliver:courier marketplace_delivery.deliver:super_admin marketplace_delivery.manage:super_admin marketplace_delivery.review:administrator marketplace_delivery.review:super_admin marketplace_delivery.view:administrator marketplace_delivery.view:super_admin',
  'an Administrator sees and reviews; only Super Admin changes prices; a courier only delivers');

-- B. ZONE
create function pg_temp.zone(p_s jsonb, p_gov text, p_area text) returns text language sql as $$
  select coalesce((select (z ->> 'zone') || ' ' || (z ->> 'medium') || ' ' || (z ->> 'days') from app.marketplace_delivery_zone(p_s, p_gov, p_area) z where z is not null), 'none');
$$;
select is(pg_temp.zone(pg_temp.s(), 'cairo', 'new-cairo'), 'z1 [200, 300] [1, 2]', 'a Cairo place');
select is(pg_temp.zone(pg_temp.s(), 'cairo', null), 'z1 [200, 300] [1, 2]', 'a governorate without a place');
select is(pg_temp.zone(pg_temp.s(), 'qalyubia', 'banha'), 'z2 [450, 700] [2, 4]', 'a Delta place');
select is(pg_temp.zone(pg_temp.s(), 'qalyubia', 'obour'), 'z1 [200, 300] [1, 2]', 'Obour follows Cairo');
select is(pg_temp.zone(pg_temp.s(), 'assiut', null), 'z3 [900, 1400] [3, 6]', 'a far governorate');
select is(pg_temp.zone(pg_temp.s(), 'atlantis', null), 'none', 'an unknown governorate');
select is(pg_temp.zone(jsonb_set(pg_temp.s(), '{places,matrouh/siwa}', '{"off": true}'), 'matrouh', 'siwa'), 'none', 'a place that is not delivered');
select is(pg_temp.zone(jsonb_set(pg_temp.s(), '{zones,z3,on}', 'false'), 'assiut', null), 'none', 'a zone switched off');
select is(app.marketplace_delivery_zone_key(jsonb_set(pg_temp.s(), '{zones,z3,on}', 'false'), 'assiut', null), 'z3', 'which still has a name');
select is(pg_temp.zone(jsonb_set(pg_temp.s(), '{places,cairo/maadi}', '{"own": {"days": [1, 3], "light": [70, 120], "medium": [250, 400], "heavy": [700, 1000]}}'), 'cairo', 'maadi'),
  'z1 [250, 400] [1, 3]', 'a place with its own prices');

-- C. SIZE
create function pg_temp.size(p_items jsonb) returns text language sql as $$ select app.marketplace_delivery_size(pg_temp.s(), p_items) $$;
select is(pg_temp.size('[{"type":"wall_panel","qty":39}]'), 'medium', '39 panels');
select is(pg_temp.size('[{"type":"wall_panel","qty":40}]'), 'heavy', '40 panels go up one step');
select is(pg_temp.size('[{"type":"wallpaper","qty":49}]'), 'light', '49 rolls');
select is(pg_temp.size('[{"type":"wallpaper","qty":50}]'), 'medium', '50 rolls go up one step');
select is(pg_temp.size('[{"type":"wallpaper","qty":25},{"type":"wallpaper","qty":25}]'), 'medium', 'two lines of one type add up');
select is(pg_temp.size('[{"type":"poster","qty":1000}]'), 'light', '0 means the quantity never raises it');
select is(pg_temp.size('[{"type":"armored_door","qty":1}]'), 'heavy', 'heavy stays heavy');
select is(pg_temp.size('[{"type":"wallpaper","qty":1},{"type":"interior_door","qty":1}]'), 'medium', 'the largest wins');
select is(pg_temp.size('[{"type":"a_new_type","qty":1}]'), 'medium', 'a type without a size is medium');

-- D. DOCUMENT
create function pg_temp.refused(p_s jsonb, p_path text, p_label text) returns text language sql as $$
  select throws_ok(format('select app.marketplace_delivery_prices_check(%L::jsonb)', p_s), '22023', 'invalid delivery prices: ' || p_path, p_label);
$$;
create function pg_temp.with(p_path text, p_value text) returns jsonb language sql as $$ select jsonb_set(pg_temp.s(), p_path::text[], p_value::jsonb) $$;
select lives_ok($$ select app.marketplace_delivery_prices_check(pg_temp.s()) $$, 'the start values pass');
select pg_temp.refused(null, 'document', 'nothing');
select pg_temp.refused('[]', 'document', 'not an object');
select pg_temp.refused(pg_temp.s() || '{"extra": 1}', 'extra', 'an extra key');
select pg_temp.refused(pg_temp.s() - 'fast_by', 'fast_by', 'a missing key');
select pg_temp.refused(pg_temp.with('{fast_by}', '"nobody"'), 'fast_by', 'fast_by has two values');
select pg_temp.refused(pg_temp.with('{both_pay}', '"seller"'), 'both_pay', 'nobody chooses who pays when both offers apply');
select pg_temp.refused(pg_temp.with('{fast_enabled}', '1'), 'fast_enabled', 'a switch is true or false');
select pg_temp.refused(pg_temp.with('{approve_percent}', '10'), 'approve_percent', 'the approval limit is not below the allowed one');
select pg_temp.refused(pg_temp.with('{zones,z1,medium}', '[-1, 300]'), 'zones.z1.medium', 'a negative price');
select pg_temp.refused(pg_temp.with('{zones,z1,medium}', '[200.5, 300]'), 'zones.z1.medium', 'a price with decimals');
select pg_temp.refused(pg_temp.with('{zones,z2,heavy}', '[1200, 20001]'), 'zones.z2.heavy', 'a price above 20,000');
select pg_temp.refused(pg_temp.with('{zones,z2,heavy}', '["1200", 1800]'), 'zones.z2.heavy', 'a price that is text');
select pg_temp.refused(pg_temp.with('{zones,z1,light}', '[60, 59]'), 'zones.z1.light', 'fast below normal');
select lives_ok($$ select app.marketplace_delivery_prices_check(pg_temp.with('{zones,z1,light}', '[60, 0]') || '{"fast_enabled": false}') $$, 'which is fine while fast is off');
select pg_temp.refused(pg_temp.with('{zones,z1,days}', '[3, 2]'), 'zones.z1.days', 'days from after to');
select pg_temp.refused(pg_temp.with('{zones,z1,days}', '[1]'), 'zones.z1.days', 'one day only');
select pg_temp.refused(pg_temp.s() #- '{zones,z3}', 'zones.z3', 'a missing zone');
select pg_temp.refused(pg_temp.with('{zones,z4}', '{}'), 'zones.z4', 'a fourth zone');
select pg_temp.refused(pg_temp.s() #- '{governorates,suez}', 'governorates.suez', 'a missing governorate');
select pg_temp.refused(pg_temp.with('{governorates,atlantis}', '"z1"'), 'governorates.atlantis', 'an unknown governorate');
select pg_temp.refused(pg_temp.with('{governorates,suez}', '"z9"'), 'governorates.suez', 'an unknown zone');
select pg_temp.refused(pg_temp.with('{places,cairo/atlantis}', '{"zone": "z2"}'), 'places.cairo/atlantis', 'an unknown place');
select pg_temp.refused(pg_temp.with('{places,cairo/maadi}', '{"zone": "z2", "off": true}'), 'places.cairo/maadi', 'two rules for one place');
select pg_temp.refused(pg_temp.with('{places,cairo/maadi}', '{"off": false}'), 'places.cairo/maadi.off', 'off is only ever true');
select pg_temp.refused(pg_temp.with('{places,cairo/maadi}', '{"own": {"days": [1, 3], "light": [70, 120], "medium": [250, 400]}}'), 'places.cairo/maadi.own.heavy', 'own prices need all sizes');
select pg_temp.refused(pg_temp.s() #- '{types,paint}', 'types.paint', 'a missing type');
select pg_temp.refused(pg_temp.with('{types,rockets}', '{"size": "light", "raise_at": 0}'), 'types.rockets', 'an unknown type');
select pg_temp.refused(pg_temp.with('{types,paint}', '{"size": "huge", "raise_at": 0}'), 'types.paint', 'an unknown size');
select pg_temp.refused(pg_temp.with('{types,paint}', '{"size": "light"}'), 'types.paint', 'a type without its number');
select lives_ok($$ select app.marketplace_delivery_prices_check(pg_temp.with('{platform_offer}', '{"on": true, "min_egp": 3000, "zones": ["z1"], "last_day": "2027-01-31", "max_showrooms": 3}')) $$, 'a complete Aladdin offer');
select pg_temp.refused(pg_temp.with('{platform_offer}', '{"on": true, "min_egp": null, "zones": ["z1"], "last_day": "2027-01-31", "max_showrooms": 3}'), 'platform_offer.min_egp', 'an offer without a minimum');
select pg_temp.refused(pg_temp.with('{platform_offer}', '{"on": true, "min_egp": 3000, "zones": [], "last_day": "2027-01-31", "max_showrooms": 3}'), 'platform_offer.zones', 'an offer without a zone');
select pg_temp.refused(pg_temp.with('{platform_offer}', '{"on": true, "min_egp": 3000, "zones": ["z1"], "last_day": null, "max_showrooms": 3}'), 'platform_offer.last_day', 'an offer without a last day');
select pg_temp.refused(pg_temp.with('{platform_offer}', '{"on": true, "min_egp": 3000, "zones": ["z1"], "last_day": "2027-02-31", "max_showrooms": 3}'), 'platform_offer.last_day', 'a day that does not exist');
select pg_temp.refused(pg_temp.with('{platform_offer}', '{"on": false, "zones": [], "last_day": null, "max_showrooms": 3}'), 'platform_offer.min_egp', 'a key missing from the offer');
select is(pg_temp.s() #>> '{platform_offer,max_showrooms}', '3', 'the offer starts with three showrooms at most');
select pg_temp.refused(pg_temp.with('{platform_offer,max_showrooms}', '0'), 'platform_offer.max_showrooms', 'at least one showroom');
select pg_temp.refused(pg_temp.with('{platform_offer,max_showrooms}', '21'), 'platform_offer.max_showrooms', 'at most twenty');
select pg_temp.refused((pg_temp.s() #- '{platform_offer,max_showrooms}'), 'platform_offer.max_showrooms', 'and never missing');

-- E. SAVE
select set_config('t.new', pg_temp.with('{zones,z1,medium}', '[350, 400]')::text, true);
select pg_temp.act_as('70000001-0000-4000-8000-000000000001');
select throws_ok($$ select public.admin_marketplace_delivery_prices() $$, '42501', null, 'a non-admin cannot read');
select pg_temp.back();
select pg_temp.act_as('55555555-5555-4555-8555-555555555555');
select is(public.admin_marketplace_delivery_prices() - 'settings' - 'history', '{"version": 1, "in_use": false}'::jsonb, 'an Administrator reads, and sees it is not in use');
select throws_ok($$ select public.admin_marketplace_delivery_prices_save(current_setting('t.new')::jsonb, 1, 'not mine') $$, '42501', null, 'an Administrator cannot save');
select pg_temp.back();
select pg_temp.act_as('11111111-1111-4111-8111-111111111111');
select throws_ok($$ select public.admin_marketplace_delivery_prices_save(current_setting('t.new')::jsonb, 1, ' ') $$, '22023', 'a reason of 3-500 characters is required', 'a reason is required');
select throws_ok($$ select public.admin_marketplace_delivery_prices_save(current_setting('t.s')::jsonb, 1, 'nothing new') $$, '22023', 'no changes', 'an equal save is refused');
select throws_ok($$ select public.admin_marketplace_delivery_prices_save('{}', 1, 'nothing left') $$, '22023', 'invalid delivery prices: allow_percent', 'a wrong document is refused');
select is(public.admin_marketplace_delivery_prices_save(current_setting('t.new')::jsonb, 1, 'fuel went up'), 2, 'a save is the next version');
select throws_ok($$ select public.admin_marketplace_delivery_prices_save(current_setting('t.s')::jsonb, 1, 'an old page') $$, '22023', 'stale settings', 'a stale save is refused');
select throws_ok($$ select public.admin_marketplace_delivery_prices_save(current_setting('t.s')::jsonb, null, 'no version') $$, '22023', 'stale settings', 'a save without a version is refused');
select is(public.admin_marketplace_delivery_prices() #> '{history,0,changes}',
  '[{"key":"zones.z1.medium.0","from":200,"to":350},{"key":"zones.z1.medium.1","from":300,"to":400}]'::jsonb, 'history names each changed value');
select is(public.admin_marketplace_delivery_prices() #>> '{history,0,reason}', 'fuel went up', 'and the reason');
select is(public.admin_marketplace_delivery_prices() #> '{history,1,changes}', '[]'::jsonb, 'the first version changed nothing');
select is(public.admin_marketplace_delivery_prices_save(current_setting('t.new')::jsonb #- '{places,qalyubia/obour}', 2, 'Obour is not Cairo'), 3, 'removing a place');
select is(public.admin_marketplace_delivery_prices() #> '{history,0,changes}', '[{"key":"places.qalyubia/obour","from":{"zone":"z1"},"to":null}]'::jsonb, 'history shows a removed place whole');
select pg_temp.back();
select is((select created_by from app.marketplace_delivery_prices_current()), '11111111-1111-4111-8111-111111111111'::uuid, 'the version names who saved it');
select throws_ok($$ update public.marketplace_delivery_price_versions set reason = 'other' $$, '23514', null, 'a version is never edited');
select throws_ok($$ delete from public.marketplace_delivery_price_versions $$, '23514', null, 'a version is never deleted');

select * from finish();
rollback;
