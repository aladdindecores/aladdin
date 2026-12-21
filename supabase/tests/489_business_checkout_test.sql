-- pgTAP: a business buys to its branch address (20261221090002).
--   A. who receives the order lives on the branch address; a number must be confirmed by the business;
--   B. only someone who manages the business can use its address;
--   C. the order keeps the branch address, recipient and snapshot;
--   D. pickup by a business that has only a confirmed business number.
-- Seller fixture as in test 300 (showroom A of seed-pilot); the buying business is created here.
create extension if not exists pgtap;

begin;
select no_plan();

update auth.users set email_confirmed_at = now() where email_confirmed_at is null;
select set_config('t.a', '9c000000-cccc-4ccc-8ccc-000000000001', true);
select set_config('t.b', '91000005-1111-4111-8111-000000000005', true);
select set_config('t.seller', '70000001-0000-4000-8000-000000000001', true);
select set_config('t.stranger', '70000009-0000-4000-8000-000000000009', true);
select set_config('t.cairo_area', (select min(key) from app.place_cities where governorate_key = 'cairo'), true);

select set_config('app.marketplace_seller_write', 'on', true);
insert into public.marketplace_seller_accounts (organization_id, status, approved_at)
values (current_setting('t.a')::uuid, 'approved', now()), (current_setting('t.b')::uuid, 'approved', now())
on conflict (organization_id) do update set status = 'approved', approved_at = now();
select set_config('app.marketplace_seller_write', 'off', true);

create function pg_temp.as_user(p_uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.prep(p_lines text, p_fulfil text, p_addr text, p_speed text, p_pay text, p_session text default null)
returns jsonb language sql as $$
  select public.marketplace_checkout_prepare(p_lines::jsonb, p_fulfil, nullif(p_addr, '')::uuid, p_speed, p_pay, nullif(p_session, '')::uuid);
$$;
-- ---------------------------------------------------------------------------
-- fixture: two published products of showroom A with stock; delivery, next day, payments, pickup
-- ---------------------------------------------------------------------------
reset role;
select pg_temp.as_user(current_setting('t.seller'));
select set_config('t.p1', (public.marketplace_seller_product_save(jsonb_build_object(
  'organization_id', current_setting('t.a'), 'product_type_key', 'wallpaper', 'name_ar', 'ورق طلبات', 'name_en', 'Order paper',
  'variants', jsonb_build_array(jsonb_build_object('sku', 'CHK-1', 'selling_unit', 'roll', 'price_egp', 100)))) ->> 'id'), true);
select set_config('t.p2', (public.marketplace_seller_product_save(jsonb_build_object(
  'organization_id', current_setting('t.a'), 'product_type_key', 'wallpaper', 'name_ar', 'ورق ثاني', 'name_en', 'Second paper',
  'variants', jsonb_build_array(jsonb_build_object('sku', 'CHK-2', 'selling_unit', 'roll', 'price_egp', 250)))) ->> 'id'), true);
select set_config('t.loc', public.marketplace_seller_default_location(current_setting('t.a')::uuid)::text, true);
select public.marketplace_seller_stock_adjust((select id from public.marketplace_product_variants where sku = 'CHK-1'),
  current_setting('t.loc')::uuid, 10, 'chk-stock-0001');
select public.marketplace_seller_stock_adjust((select id from public.marketplace_product_variants where sku = 'CHK-2'),
  current_setting('t.loc')::uuid, 1, 'chk-stock-0002');
select public.marketplace_seller_delivery_areas_save(current_setting('t.a')::uuid,
  jsonb_build_array(jsonb_build_object('governorate_key', 'cairo')));
select public.marketplace_seller_delivery_terms_save(current_setting('t.a')::uuid,
  jsonb_build_object('preparation_days', 2, 'pickup_instructions', 'Ask at reception'),
  jsonb_build_array(jsonb_build_object('governorate_key', 'cairo', 'fee_egp', 60, 'duration_min_days', 1, 'duration_max_days', 3,
                                       'next_day_available', true, 'next_day_fee_egp', 40)));
select public.marketplace_seller_payment_settings_save(current_setting('t.a')::uuid,
  '{"cod_enabled":true,"instapay_enabled":true,"instapay_full_enabled":true,"instapay_address":"decore@instapay","instapay_account_name":"Decore Store","instapay_deposit_percent":30}'::jsonb);
select public.marketplace_seller_pickup_set(current_setting('t.a')::uuid, true);
reset role;
set local session_replication_role = replica;
update public.marketplace_products set status = 'published', published_at = now()
 where id in (current_setting('t.p1')::uuid, current_setting('t.p2')::uuid);
set local session_replication_role = origin;
select set_config('t.s1', (select slug from public.marketplace_products where id = current_setting('t.p1')::uuid), true);
select set_config('t.s2', (select slug from public.marketplace_products where id = current_setting('t.p2')::uuid), true);
select set_config('t.lines', jsonb_build_array(
  jsonb_build_object('slug', current_setting('t.s1'), 'sku', 'CHK-1', 'qty', 3),
  jsonb_build_object('slug', current_setting('t.s2'), 'sku', 'CHK-2', 'qty', 1))::text, true);
select set_config('t.line1', jsonb_build_array(jsonb_build_object('slug', current_setting('t.s1'), 'sku', 'CHK-1', 'qty', 2))::text, true);

-- the buying business: one owner with no phone on the account, two branches -----------------------------
\set owner '48900000-0000-4000-8000-000000000001'
\set org   '9c000000-cccc-4ccc-8ccc-000000000489'
\set br1   '48900000-0000-4000-8000-0000000000b1'
\set br2   '48900000-0000-4000-8000-0000000000b2'
reset role;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
values (:'owner'::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'o489@probe.test',
        extensions.crypt('Correct-Horse-1', extensions.gen_salt('bf')), now(), '{}', now(), now());
insert into public.organizations (id, name, org_type, status, is_verified, contact_phone, created_by)
  values (:'org'::uuid, 'Delta Buyer Showroom', 'showroom_dealer', 'pending_verification', false, '+201048900001', :'owner'::uuid);
with m as (insert into public.memberships (user_id, organization_id, status, accepted_at)
             values (:'owner'::uuid, :'org'::uuid, 'active', now()) returning id)
insert into public.membership_capabilities (membership_id, capability_key) select id, 'org.manage' from m;
insert into public.branches (id, organization_id, name) values (:'br1'::uuid, :'org'::uuid, 'Main'), (:'br2'::uuid, :'org'::uuid, 'Second');
insert into app.organization_confirmed_phones (organization_id, phone_e164) values (:'org'::uuid, '+201048900010');
select set_config('t.owner', :'owner', true);
select set_config('t.org', :'org', true);
select set_config('t.br1', :'br1', true);
select set_config('t.br2', :'br2', true);
select set_config('t.addr', '48900000-0000-4000-8000-0000000000a1', true);
select set_config('t.addr2', '48900000-0000-4000-8000-0000000000a2', true);

create function pg_temp.save(p_branch text, p_addr text, p_recipient jsonb default '{}'::jsonb) returns jsonb language sql as $$
  select public.business_address_save(current_setting('t.org')::uuid, p_branch::uuid, jsonb_build_object('id', p_addr,
    'governorate_key', 'cairo', 'area_key', current_setting('t.cairo_area'), 'street', '5 Branch Road', 'building', '2', 'floor', '1',
    'apartment', '3', 'landmark', 'beside the bank') || p_recipient);
$$;
create function pg_temp.to_person(p_phone text) returns jsonb language sql as $$
  select jsonb_build_object('recipient_first_name', 'Mona', 'recipient_last_name', 'Adel', 'recipient_phone_e164', p_phone);
$$;
create function pg_temp.missing(p_addr text, p_fulfil text default 'delivery') returns jsonb language sql as $$
  select pg_temp.prep(current_setting('t.line1'), p_fulfil, p_addr, 'standard', 'cod') -> 'missing';
$$;

-- A. recipient --------------------------------------------------------------------------------------
select pg_temp.as_user(current_setting('t.owner'));
select lives_ok($$select pg_temp.save(current_setting('t.br1'), current_setting('t.addr'), pg_temp.to_person('+201048900010'))$$,
  'A1. the owner saves who receives orders at the main branch');
select lives_ok($$select pg_temp.save(current_setting('t.br2'), current_setting('t.addr2'))$$, 'A2. a branch address may have no recipient yet');
select throws_ok($$select pg_temp.save(current_setting('t.br2'), current_setting('t.addr2'), '{"recipient_first_name":"Only"}')$$,
  '22023', null, 'A3. a part of a recipient is refused');
select throws_ok($$select pg_temp.save(current_setting('t.br2'), current_setting('t.addr2'), pg_temp.to_person('01048900010'))$$,
  '22023', null, 'A4. the recipient number must be E.164');
select is(pg_temp.missing(current_setting('t.addr')), '[]'::jsonb, 'A5. a confirmed recipient is ready');
select is(pg_temp.missing(current_setting('t.addr2')) ? 'recipient_missing', true, 'A6. no recipient: recipient_missing');
select lives_ok($$select pg_temp.save(current_setting('t.br1'), current_setting('t.addr'), pg_temp.to_person('+201048900099'))$$, 'A7. the number is edited');
select is(pg_temp.missing(current_setting('t.addr')) ? 'phone_unverified', true, 'A8. an edited number is unconfirmed');
select pg_temp.save(current_setting('t.br1'), current_setting('t.addr'), pg_temp.to_person('+201048900010'));
select pg_temp.save(current_setting('t.br1'), current_setting('t.addr'));
select is((select recipient_phone_e164 from public.business_addresses where id = current_setting('t.addr')::uuid), '+201048900010',
  'A9. saving without the recipient keys keeps the recipient');

-- B. who may use it -----------------------------------------------------------------------------------
select pg_temp.as_user(current_setting('t.stranger'));
select is(pg_temp.missing(current_setting('t.addr')) ? 'address_missing', true, 'B1. a stranger cannot buy to this branch');

-- C. the order ------------------------------------------------------------------------------------------
select pg_temp.as_user(current_setting('t.owner'));
select set_config('t.q', pg_temp.prep(current_setting('t.line1'), 'delivery', current_setting('t.addr'), 'standard', 'cod')::text, true);
update public.branches set is_active = false where id = current_setting('t.br1')::uuid;
select throws_ok($$select public.marketplace_checkout_confirm((current_setting('t.q')::jsonb ->> 'session_id')::uuid,
  current_setting('t.q')::jsonb ->> 'quote_hash', 'biz-order-0001', null)$$, '23514', 'mp:address_missing', 'C1. a deactivated branch cannot receive');
update public.branches set is_active = true where id = current_setting('t.br1')::uuid;
select lives_ok($$select public.marketplace_checkout_confirm((current_setting('t.q')::jsonb ->> 'session_id')::uuid,
  current_setting('t.q')::jsonb ->> 'quote_hash', 'biz-order-0002', null)$$, 'C2. the business places the order');
select row_eq($$select business_address_id, address_id, buyer_name, buyer_phone, address_snapshot ->> 'street'
    from public.marketplace_orders where idempotency_key = 'biz-order-0002'$$,
  row('48900000-0000-4000-8000-0000000000a1'::uuid, null::uuid, 'Mona Adel'::text, '+201048900010'::text, '5 Branch Road'::text),
  'C3. the order keeps the branch address, the recipient and the snapshot');

-- D. pickup ---------------------------------------------------------------------------------------------
select is(pg_temp.missing('', 'pickup') ? 'phone_unverified', true, 'D1. an unconfirmed business number cannot pick up');
insert into app.organization_confirmed_phones (organization_id, phone_e164) values (current_setting('t.org')::uuid, '+201048900001');
select is(pg_temp.missing('', 'pickup'), '[]'::jsonb, 'D2. a confirmed business number is enough for pickup');

select * from finish();
rollback;
