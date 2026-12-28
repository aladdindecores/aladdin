-- pgTAP: delivery in the catalogue, the cart and checkout (ADR-0046 stage 2; 20261227090003).
--
--   A. OFF       with the switch off every answer comes from the showroom's own places, as before.
--   B. COURIER   Aladdin's prices: size, zone, exceptions, dates, no place chosen.
--   C. OFFERS    the showroom's, Aladdin's, both; two showrooms in one cart; who bears it.
--   D. SELF      the showroom's own prices.
--   E. CHECKOUT  cart equals quote, a price changed meanwhile, what an order keeps.
--   F. READY     what a showroom still has to fill in.
--   G. PRIVATE   nothing internal in a public answer.
--
-- Fixtures (seed-pilot): showrooms 9c000000-...001 (owner 70000001) and 91000005-...005 (owner 71000005), buyer 70000009.
create extension if not exists pgtap;

begin;
select no_plan();

update auth.users set email_confirmed_at = now()
  where id in ('70000001-0000-4000-8000-000000000001', '71000005-0000-4000-8000-000000000005', '70000009-0000-4000-8000-000000000009');
select set_config('t.a', '9c000000-cccc-4ccc-8ccc-000000000001', true), set_config('t.b', '91000005-1111-4111-8111-000000000005', true);
select set_config('app.marketplace_seller_write', 'on', true);
insert into public.marketplace_seller_accounts (organization_id, status, approved_at)
values (current_setting('t.a')::uuid, 'approved', now()), (current_setting('t.b')::uuid, 'approved', now())
on conflict (organization_id) do update set status = 'approved', approved_at = now();
select set_config('app.marketplace_seller_write', 'off', true);

create function pg_temp.as_user(p_uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.product(p_org text, p_type text, p_sku text, p_price numeric) returns void language plpgsql as $$
declare v_id uuid;
begin
  v_id := (public.marketplace_seller_product_save(jsonb_build_object('organization_id', p_org, 'product_type_key', p_type, 'name_ar', 'منتج ' || p_sku, 'name_en', 'Product ' || p_sku,
    'variants', jsonb_build_array(jsonb_build_object('sku', p_sku, 'selling_unit', 'piece', 'price_egp', p_price)))) ->> 'id')::uuid;
  perform public.marketplace_seller_stock_adjust((select id from public.marketplace_product_variants where sku = p_sku and product_id = v_id),
    public.marketplace_seller_default_location(p_org::uuid), 500, 'stock-' || p_sku);
  perform set_config('t.slug.' || replace(p_sku, '-', '_'), (select slug from public.marketplace_products where id = v_id), true);
  perform set_config('t.id.' || replace(p_sku, '-', '_'), v_id::text, true);
end;
$$;

select pg_temp.as_user('70000001-0000-4000-8000-000000000001');
select pg_temp.product(current_setting('t.a'), 'wall_panel', 'PANEL', 850), pg_temp.product(current_setting('t.a'), 'wallpaper', 'PAPER', 100);
select public.marketplace_seller_delivery_areas_save(current_setting('t.a')::uuid, '[{"governorate_key":"cairo"}]');
select public.marketplace_seller_delivery_terms_save(current_setting('t.a')::uuid, '{"preparation_days":2}',
  '[{"governorate_key":"cairo","fee_egp":75,"duration_min_days":1,"duration_max_days":3,"next_day_available":true,"next_day_fee_egp":40}]');
select public.marketplace_seller_payment_settings_save(current_setting('t.a')::uuid, '{"cod_enabled":true}');
select pg_temp.as_user('71000005-0000-4000-8000-000000000005');
select pg_temp.product(current_setting('t.b'), 'spc_flooring', 'FLOOR', 640);
select public.marketplace_seller_delivery_areas_save(current_setting('t.b')::uuid, '[{"governorate_key":"cairo"}]');
select public.marketplace_seller_delivery_terms_save(current_setting('t.b')::uuid, '{"preparation_days":2}',
  '[{"governorate_key":"cairo","fee_egp":50,"duration_min_days":1,"duration_max_days":2}]');
select public.marketplace_seller_payment_settings_save(current_setting('t.b')::uuid, '{"cod_enabled":true}');
set local session_replication_role = replica;
update public.marketplace_products set status = 'published', published_at = now()
 where id in (current_setting('t.id.PANEL')::uuid, current_setting('t.id.PAPER')::uuid, current_setting('t.id.FLOOR')::uuid);
set local session_replication_role = origin;

update public.profiles set phone_e164 = '+201999000009', phone_country_iso2 = 'EG', phone_national = '01999000009', phone_verified_at = now()
 where user_id = '70000009-0000-4000-8000-000000000009';
delete from public.marketplace_buyer_addresses where user_id = '70000009-0000-4000-8000-000000000009';
select pg_temp.as_user('70000009-0000-4000-8000-000000000009');
select public.marketplace_buyer_address_save(jsonb_build_object('id', 'a0000000-0000-4000-8000-0000000000c1', 'kind', 'home', 'governorate_key', 'cairo', 'area_key', 'new-cairo',
  'street', '12 Example Street', 'building', '4', 'floor', '3', 'apartment', '7', 'landmark', 'next to the pharmacy', 'recipient_first_name', 'Test',
  'recipient_last_name', 'Buyer', 'recipient_phone_e164', '+201999000009'));

create function pg_temp.lines(variadic p text[]) returns jsonb language sql as $$ -- 'SKU', 'qty', ...
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('slug', current_setting('t.slug.' || p[i]), 'sku', p[i], 'qty', nullif(p[i + 1], '')::int)) order by i)
    from generate_series(1, array_length(p, 1), 2) i;
$$;
create function pg_temp.cart(p_lines jsonb, p_gov text default 'cairo', p_area text default 'new-cairo') returns text language sql as $$
  select string_agg((x -> 'delivery' ->> 'status') || ' ' || coalesce(x -> 'delivery' ->> 'fee_egp', '-') || ' ' || coalesce(x -> 'delivery' ->> 'free_offer', '-'), ', ' order by (x ->> 'index')::int)
    from jsonb_array_elements(public.marketplace_public_cart(p_lines, p_gov, p_area) -> 'sellers') x;
$$;
create function pg_temp.prep(p_lines jsonb, p_speed text default 'standard') returns jsonb language sql as $$
  select public.marketplace_checkout_prepare(p_lines, 'delivery', 'a0000000-0000-4000-8000-0000000000c1', p_speed, 'cod', null);
$$;
create function pg_temp.fee(p_lines jsonb, p_speed text default 'standard') returns text language sql as $$
  select trim_scale((q -> 'quote' ->> 'delivery_fee_egp')::numeric) || ' ' || coalesce(q -> 'quote' -> 'delivery' ->> 'free_offer', '-') from (select pg_temp.prep(p_lines, p_speed) as q) x;
$$;
-- one showroom, one place: "fee extra status"
create function pg_temp.terms(p_org text, p_type text, p_qty integer, p_gov text, p_area text default null) returns text language sql as $$
  select concat_ws(' ', t ->> 'status', trim_scale((t ->> 'fee_egp')::numeric), '+' || trim_scale((t -> 'next_day' ->> 'fee_egp')::numeric))
    from (select app.marketplace_delivery_terms_v2(p_org::uuid, p_gov, p_area, jsonb_build_array(jsonb_build_object('type', p_type, 'qty', p_qty))) as t) x;
$$;
create function pg_temp.bearer(p_org text, p_gov text, p_subtotal numeric, p_all_free boolean default false) returns text language sql as $$
  select (c -> 'basis' ->> 'borne_by') || ' ' || coalesce(c ->> 'free_offer', '-')
    from (select app.marketplace_delivery_calc(p_org::uuid, p_gov, null, '[{"type":"wall_panel","qty":1}]', p_subtotal, p_all_free) as c) x;
$$;
create function pg_temp.doc(p jsonb) returns void language sql as $$
  insert into public.marketplace_delivery_price_versions (version, settings, reason)
  select version + 1, settings || p, 'test' from app.marketplace_delivery_prices_current();
$$;
create function pg_temp.day(n integer) returns text language sql as $$ select to_char((now() at time zone 'Africa/Cairo')::date + n, 'YYYY-MM-DD') $$;

-- A. OFF
select is(app.marketplace_delivery_terms(current_setting('t.a')::uuid, 'cairo', 'new-cairo'), jsonb_build_object(
  'configured', true, 'status', 'available', 'fee_egp', 75.00, 'fee_min_egp', null, 'fee_max_egp', null, 'prep_days', 2, 'min_days', 3, 'max_days', 5,
  'earliest', pg_temp.day(3), 'latest', pg_temp.day(5), 'free_min_egp', null, 'next_day', jsonb_build_object('fee_egp', 40.00, 'arrival', pg_temp.day(1)),
  'pickup_available', (app.marketplace_delivery_terms(current_setting('t.a')::uuid, null, null) -> 'pickup_available'), 'pickup_instructions', null), 'off: the showroom''s own terms, key by key');
select is(app.marketplace_delivery_terms(current_setting('t.a')::uuid, 'giza', null) ->> 'status', 'not_available', 'off: an uncovered place');
select is(app.marketplace_delivery_terms(current_setting('t.a')::uuid, null, null) ->> 'fee_max_egp', '75.00', 'off: no place chosen');
select is(pg_temp.cart(pg_temp.lines('PANEL', '40')), 'available 75.00 -', 'off: quantity changes nothing in the cart');
select is(public.marketplace_public_cart(pg_temp.lines('PANEL', '1'), 'cairo', 'new-cairo') #> '{sellers,0,delivery}', '{"status":"available","fee_egp":75.00,"free_min_egp":null}'::jsonb, 'off: the cart answer has no new key');
select is(pg_temp.fee(pg_temp.lines('PANEL', '40')), '75 -', 'off: nor at checkout');
select is(pg_temp.fee(pg_temp.lines('PANEL', '1'), 'next_day'), '115 -', 'off: next day adds its own fee');
select ok(not (pg_temp.prep(pg_temp.lines('PANEL', '1')) -> 'quote' -> 'delivery') ?| array['delivered_by', 'free_offer'], 'off: the quote has no new key');
select ok(not public.marketplace_public_delivery(current_setting('t.slug.PANEL'), 'cairo', null) ?| array['delivered_by', 'free_offer'], 'off: nor the product page');

update public.marketplace_platform_settings set central_payment_enabled = true;

-- B. COURIER
select is(pg_temp.terms(current_setting('t.a'), 'wall_panel', 12, 'cairo', 'new-cairo'), 'available 200 +100', '12 panels to Cairo');
select is(pg_temp.terms(current_setting('t.a'), 'wall_panel', 40, 'cairo', 'new-cairo'), 'available 600 +300', '40 panels are heavy');
select is(pg_temp.terms(current_setting('t.a'), 'wall_panel', 12, 'qalyubia', 'obour'), 'available 200 +100', 'Obour at the Cairo price');
select is(pg_temp.terms(current_setting('t.a'), 'wall_panel', 12, 'qalyubia'), 'available 450 +250', 'a place the showroom never listed');
select is(pg_temp.terms(current_setting('t.a'), 'wall_panel', 12, 'atlantis'), 'not_available', 'a place that does not exist');
select is((select t - 'pickup_available' from app.marketplace_delivery_terms_v2(current_setting('t.a')::uuid, 'cairo', 'new-cairo', '[{"type":"wallpaper","qty":1}]') t), jsonb_build_object(
  'configured', true, 'status', 'available', 'fee_egp', 60, 'fee_min_egp', null, 'fee_max_egp', null, 'prep_days', 2, 'min_days', 3, 'max_days', 4,
  'earliest', pg_temp.day(3), 'latest', pg_temp.day(4), 'free_min_egp', null, 'next_day', jsonb_build_object('fee_egp', 50, 'arrival', pg_temp.day(3)),
  'pickup_instructions', null, 'delivered_by', 'aladdin'), 'normal after preparation and the zone''s days; fast the day after preparation');
select is((select (t ->> 'status') || ' ' || (t ->> 'fee_min_egp') || ' ' || (t ->> 'fee_max_egp') || ' ' || (t ->> 'min_days') || ' ' || (t ->> 'max_days')
             from app.marketplace_delivery_terms(current_setting('t.a')::uuid, null, null) t), 'needs_area 60 2200 3 8', 'no place chosen: the whole list');
select is((select (t ->> 'fee_min_egp') || ' ' || (t ->> 'fee_max_egp') from app.marketplace_delivery_terms_v2(current_setting('t.a')::uuid, null, null, '[{"type":"wallpaper","qty":1}]') t),
  '60 120', 'and for one product only its size');
select is((public.marketplace_public_delivery(current_setting('t.slug.PAPER'), 'cairo', null) ->> 'fee_egp')::numeric, 60::numeric, 'the product page shows the price of one piece');
select is((select (x -> 'delivery' ->> 'fee_egp')::numeric from jsonb_array_elements(public.marketplace_public_browse(p_query => 'Product PANEL', p_governorate => 'cairo') -> 'items') x), 200::numeric, 'and so does its card');
select pg_temp.doc((select jsonb_build_object('places', settings -> 'places' || '{"cairo/new-cairo": {"off": true}}') from app.marketplace_delivery_prices_current()));
select is(pg_temp.cart(pg_temp.lines('PANEL', '1')), 'not_available - -', 'a place Aladdin does not reach');
select ok(pg_temp.prep(pg_temp.lines('PANEL', '1')) -> 'missing' ? 'delivery_not_available', 'is refused at checkout too');
select pg_temp.doc((select jsonb_build_object('places', (settings -> 'places') - 'cairo/new-cairo', 'fast_enabled', false) from app.marketplace_delivery_prices_current()));
select is(pg_temp.terms(current_setting('t.a'), 'wall_panel', 1, 'cairo'), 'available 200', 'fast switched off');
select pg_temp.doc('{"fast_enabled": true}');

-- C. OFFERS
select pg_temp.as_user('70000001-0000-4000-8000-000000000001');
select public.marketplace_seller_delivery_terms_save(current_setting('t.a')::uuid, '{"free_shipping_min_egp":5000}');
select pg_temp.as_user('70000009-0000-4000-8000-000000000009');
select is(pg_temp.fee(pg_temp.lines('PANEL', '12')), '0 showroom', 'the showroom''s offer');
select is(pg_temp.fee(pg_temp.lines('PANEL', '12'), 'next_day'), '100 showroom', 'fast costs the difference only');
select is(pg_temp.bearer(current_setting('t.a'), 'cairo', 10200), 'seller showroom', 'and the showroom bears it');
select is(pg_temp.cart(pg_temp.lines('PANEL', '12', 'FLOOR', '4')), 'available 200 showroom, available 200 -', 'two showrooms: each part on its own');
select pg_temp.doc('{"seller_offers": false}');
select is(pg_temp.fee(pg_temp.lines('PANEL', '12')), '200 -', 'showroom offers stopped: the buyer pays');
insert into public.marketplace_free_shipping_products (seller_organization_id, product_id) values (current_setting('t.a')::uuid, current_setting('t.id.PAPER')::uuid);
select is(pg_temp.fee(pg_temp.lines('PAPER', '1')), '60 -', 'also for a product marked free');
select pg_temp.doc('{"seller_offers": true}');
select is(pg_temp.fee(pg_temp.lines('PAPER', '1')), '0 showroom', 'a product marked free');
select is(pg_temp.fee(pg_temp.lines('PAPER', '1', 'PANEL', '1')), '200 -', 'but not with one that is not');

select pg_temp.doc(jsonb_build_object('platform_offer', jsonb_build_object('on', true, 'min_egp', 3000, 'zones', '["z1"]'::jsonb, 'last_day', pg_temp.day(0), 'max_showrooms', 3)));
select is(pg_temp.fee(pg_temp.lines('FLOOR', '5')), '0 aladdin', 'the Aladdin offer, on its last day');
select is(pg_temp.bearer(current_setting('t.b'), 'cairo', 3200), 'aladdin aladdin', 'Aladdin bears it');
select is(pg_temp.fee(pg_temp.lines('FLOOR', '4')), '200 -', 'below its minimum');
select is(pg_temp.bearer(current_setting('t.b'), 'alexandria', 3200), 'buyer -', 'outside its zones');
select is(pg_temp.cart(pg_temp.lines('PANEL', '12', 'FLOOR', '4')), 'available 200 showroom, available 200 -', 'products delivered by the showroom''s own offer do not count towards Aladdin''s');
select is((select x ->> 'free_shipping' from jsonb_array_elements(public.marketplace_public_browse(p_query => 'Product FLOOR', p_governorate => 'cairo') -> 'items') x), 'false', 'one piece of 640 is not free');
select is(pg_temp.bearer(current_setting('t.a'), 'cairo', 10200), 'seller showroom', 'both apply: the showroom pays');
select is(pg_temp.cart(pg_temp.lines('PANEL', '1', 'FLOOR', '4')), 'available 200 aladdin, available 200 aladdin', 'the showrooms without an offer of their own count together: 850 + 2560');
select is(pg_temp.cart(pg_temp.lines('PANEL', '1', 'FLOOR', '3')), 'available 200 -, available 200 -', 'together below the minimum: 850 + 1920');
select is(pg_temp.cart(pg_temp.lines('PANEL', '1', 'FLOOR', '4'), 'alexandria', null), 'available 450 -, available 450 -', 'and only in its zones');
select pg_temp.doc((select jsonb_build_object('platform_offer', settings -> 'platform_offer' || '{"max_showrooms": 1}') from app.marketplace_delivery_prices_current()));
select is(pg_temp.cart(pg_temp.lines('PANEL', '1', 'FLOOR', '20')), 'available 200 -, available 600 aladdin', 'past the limit the dearest delivery is the free one');
select is(pg_temp.cart(pg_temp.lines('PANEL', '1', 'FLOOR', '4')), 'available 200 -, available 200 aladdin', 'at the same price, the larger purchase');
select is(pg_temp.cart(pg_temp.lines('PANEL', '12', 'FLOOR', '5')), 'available 200 showroom, available 200 aladdin', 'a showroom''s own offer does not use the limit');
insert into public.marketplace_seller_delivery_modes (seller_organization_id, mode, request) values (current_setting('t.a')::uuid, 'self', 'approved');
insert into public.marketplace_seller_zone_prices (seller_organization_id, zone, size, speed, live_egp) values (current_setting('t.a')::uuid, 'z1', 'medium', 'normal', 150);
select is(pg_temp.cart(pg_temp.lines('PANEL', '1', 'FLOOR', '4')), 'available 150.00 -, available 200 -', 'products of a showroom that delivers itself do not count');
delete from public.marketplace_seller_zone_prices where seller_organization_id = current_setting('t.a')::uuid;
delete from public.marketplace_seller_delivery_modes where seller_organization_id = current_setting('t.a')::uuid;
select pg_temp.doc((select jsonb_build_object('platform_offer', settings -> 'platform_offer' || '{"max_showrooms": 3}') from app.marketplace_delivery_prices_current()));
select is(pg_temp.bearer(current_setting('t.a'), 'cairo', 3000), 'aladdin aladdin', 'only the Aladdin one applies');
select pg_temp.doc(jsonb_build_object('platform_offer', jsonb_build_object('on', true, 'min_egp', 100, 'zones', '["z1"]'::jsonb, 'last_day', pg_temp.day(0), 'max_showrooms', 3)));
select is((select x ->> 'free_shipping' from jsonb_array_elements(public.marketplace_public_browse(p_query => 'Product FLOOR', p_governorate => 'cairo', p_free_shipping => true) -> 'items') x), 'true', 'the free filter finds the Aladdin offer');
select is(public.marketplace_public_delivery(current_setting('t.slug.FLOOR'), 'cairo', null) ->> 'free_offer', 'aladdin', 'and the product page names it');
select pg_temp.doc(jsonb_build_object('platform_offer', jsonb_build_object('on', true, 'min_egp', 3000, 'zones', '["z1"]'::jsonb, 'last_day', pg_temp.day(-1), 'max_showrooms', 3)));
select is(pg_temp.fee(pg_temp.lines('FLOOR', '5')), '200 -', 'the day after its last day');
select pg_temp.doc('{"platform_offer": {"on": true, "min_egp": 3000, "zones": ["z1"], "last_day": "2099-01-01", "max_showrooms": 3}}');

-- D. SELF
insert into public.marketplace_seller_delivery_modes (seller_organization_id, mode, request) values (current_setting('t.b')::uuid, 'self', 'approved');
select is(pg_temp.terms(current_setting('t.b'), 'spc_flooring', 1, 'cairo'), 'not_available', 'no price written yet');
insert into public.marketplace_seller_zone_prices (seller_organization_id, zone, size, speed, live_egp, pending_egp) values
  (current_setting('t.b')::uuid, 'z1', 'medium', 'normal', 220, 900), (current_setting('t.b')::uuid, 'z1', 'medium', 'fast', 280, null),
  (current_setting('t.b')::uuid, 'z1', 'light', 'normal', null, 500), (current_setting('t.b')::uuid, 'z2', 'medium', 'normal', 300, null);
select is(pg_temp.terms(current_setting('t.b'), 'spc_flooring', 1, 'cairo'), 'available 220', 'the working price, never the waiting one; no fast');
select is(pg_temp.terms(current_setting('t.b'), 'wallpaper', 1, 'cairo'), 'not_available', 'a price that only waits is no price');
select is(pg_temp.terms(current_setting('t.b'), 'spc_flooring', 1, 'giza'), 'not_available', 'a place it does not cover');
select is((select (t ->> 'min_days') || '-' || (t ->> 'max_days') || ' ' || (t ->> 'delivered_by') from app.marketplace_delivery_terms_v2(current_setting('t.b')::uuid, 'cairo', null, null) t), '3-4 showroom', 'its own days');
select is((select (t ->> 'status') || ' ' || trim_scale((t ->> 'fee_min_egp')::numeric) || ' ' || trim_scale((t ->> 'fee_max_egp')::numeric) from app.marketplace_delivery_terms(current_setting('t.b')::uuid, null, null) t),
  'needs_area 220 220', 'no place chosen: only zones it covers');
select is(pg_temp.fee(pg_temp.lines('FLOOR', '5')), '220 -', 'the Aladdin offer is not for a showroom that delivers itself');
select pg_temp.doc('{"fast_by": "all", "seller_offers": false}');
select is(pg_temp.terms(current_setting('t.b'), 'spc_flooring', 1, 'cairo'), 'available 220 +60', 'fast, once every showroom may');
select pg_temp.as_user('71000005-0000-4000-8000-000000000005');
select public.marketplace_seller_delivery_terms_save(current_setting('t.b')::uuid, '{"free_shipping_min_egp":3000}');
select pg_temp.as_user('70000009-0000-4000-8000-000000000009');
select is(pg_temp.fee(pg_temp.lines('FLOOR', '5')), '0 showroom', 'its own offer is always its own business');
insert into public.marketplace_delivery_type_areas (seller_organization_id, product_type_id, governorate_key)
select current_setting('t.b')::uuid, id, 'giza' from public.marketplace_product_types where key = 'spc_flooring';
select is(pg_temp.terms(current_setting('t.b'), 'spc_flooring', 1, 'cairo'), 'not_available', 'a type it does not deliver there');
select is(pg_temp.cart(pg_temp.lines('FLOOR', '1')), 'not_available - -', 'in the cart too');
update public.marketplace_seller_delivery_modes set mode = 'aladdin' where seller_organization_id = current_setting('t.b')::uuid;
select is(pg_temp.cart(pg_temp.lines('FLOOR', '1')), 'available 200 -', 'with the courier its own exceptions do not matter');
select pg_temp.doc('{"fast_by": "aladdin", "seller_offers": true, "platform_offer": {"on": false, "min_egp": null, "zones": [], "last_day": null, "max_showrooms": 3}}');

-- E. CHECKOUT
update public.marketplace_seller_delivery_settings set free_shipping_min_egp = null;
select is(pg_temp.cart(pg_temp.lines('PANEL', '39')) || ' | ' || pg_temp.fee(pg_temp.lines('PANEL', '39')), 'available 200 - | 200 -', '39 panels: cart and checkout agree');
select is(pg_temp.cart(pg_temp.lines('PANEL', '40')) || ' | ' || pg_temp.fee(pg_temp.lines('PANEL', '40')), 'available 600 - | 600 -', '40 panels: cart and checkout agree');
select is(pg_temp.cart(pg_temp.lines('PANEL', '')), 'available 200 -', 'a cart line without a quantity is one piece');
select set_config('t.q', pg_temp.prep(pg_temp.lines('PANEL', '40'))::text, true);
select pg_temp.doc((select jsonb_build_object('zones', jsonb_set(settings -> 'zones', '{z1,heavy}', '[650, 950]')) from app.marketplace_delivery_prices_current()));
create function pg_temp.confirm(p_key text) returns jsonb language sql as $$
  select public.marketplace_checkout_confirm((current_setting('t.q')::jsonb ->> 'session_id')::uuid, current_setting('t.q')::jsonb ->> 'quote_hash', p_key, null);
$$;
select throws_ok($$ select pg_temp.confirm('central-key-1') $$, '23514', 'mp:quote_changed', 'a price changed after the quote: nothing is placed');
select is((select count(*)::int from public.marketplace_orders), 0, 'no order was written');
select set_config('t.q', pg_temp.prep(pg_temp.lines('PANEL', '40'))::text, true);
select lives_ok($$ select pg_temp.confirm('central-key-2') $$, 'the new price is accepted');
select pg_temp.doc((select jsonb_build_object('zones', jsonb_set(settings -> 'zones', '{z1,heavy}', '[700, 990]')) from app.marketplace_delivery_prices_current()));
select is((select trim_scale(delivery_fee_egp) || ' ' || (delivery_basis - 'version')::text from public.marketplace_orders),
  '650 {"mode": "aladdin", "size": "heavy", "zone": "z1", "offer": null, "speed": "standard", "borne_by": "buyer", "normal_egp": 650}', 'the order keeps what it was placed with');
select is((select (delivery_basis ->> 'version')::int from public.marketplace_orders), (select version - 1 from app.marketplace_delivery_prices_current()), 'and from which list');
select throws_ok($$ select public.marketplace_checkout_place(pg_temp.lines('PANEL', '1'), '{"name":"Test Buyer","phone":"+201999000009"}', '[]', 'old-place-1') $$, '23514', 'mp:quote_changed', 'the first checkout is closed');

-- F. READY
delete from public.marketplace_delivery_rates where seller_organization_id in (current_setting('t.a')::uuid, current_setting('t.b')::uuid);
update public.marketplace_stock_locations set supports_pickup = false where organization_id in (current_setting('t.a')::uuid, current_setting('t.b')::uuid);
select is(app.marketplace_seller_commerce_missing(current_setting('t.a')::uuid), '{}'::text[], 'with the courier no place is needed');
update public.marketplace_seller_delivery_settings set preparation_days = null where seller_organization_id = current_setting('t.a')::uuid;
select is(app.marketplace_seller_commerce_missing(current_setting('t.a')::uuid), array['preparation_days_missing'], 'only the preparation days');
update public.marketplace_seller_delivery_modes set mode = 'self' where seller_organization_id = current_setting('t.b')::uuid;
select is(app.marketplace_seller_commerce_missing(current_setting('t.b')::uuid), array['delivery_option_missing'], 'delivering itself needs a place');
insert into public.marketplace_delivery_rates (seller_organization_id, governorate_key, duration_min_days, duration_max_days) values (current_setting('t.b')::uuid, 'assiut', 1, 2);
select is(app.marketplace_seller_commerce_missing(current_setting('t.b')::uuid), array['delivery_option_missing'], 'with a price for its zone');
insert into public.marketplace_delivery_rates (seller_organization_id, governorate_key, duration_min_days, duration_max_days) values (current_setting('t.b')::uuid, 'cairo', 1, 2);
select is(app.marketplace_seller_commerce_missing(current_setting('t.b')::uuid), '{}'::text[], 'one is enough');
update public.marketplace_platform_settings set central_payment_enabled = false;
select is(app.marketplace_seller_commerce_missing(current_setting('t.a')::uuid), array['preparation_days_missing', 'delivery_option_missing'], 'off again: the old rules');
update public.marketplace_platform_settings set central_payment_enabled = true;

-- G. PRIVATE
select ok(not (public.marketplace_public_cart(pg_temp.lines('PANEL', '1', 'FLOOR', '1'), 'cairo', null)::text || public.marketplace_public_delivery(current_setting('t.slug.FLOOR'), 'cairo', null)::text
     || coalesce(public.marketplace_public_browse(p_governorate => 'cairo')::text, '') || current_setting('t.q')) ~ '(borne_by|normal_egp|"basis"|delivery_basis|pending|reference|9c000000-cccc|91000005-1111)', 'no public answer carries internals');
select ok(not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) r(role) cross join pg_proc p
   where p.pronamespace = 'app'::regnamespace and p.proname in ('marketplace_delivery_calc', 'marketplace_delivery_cart', 'marketplace_delivery_terms_v2', 'marketplace_delivery_possible', 'marketplace_delivery_terms',
     'marketplace_delivery_terms_for_type', 'marketplace_product_ships_free', 'marketplace_checkout_quote', 'marketplace_seller_commerce_missing')
     and has_function_privilege(r.role, p.oid, 'EXECUTE')), 'the helpers are closed');

select * from finish();
rollback;
