-- pgTAP: the buyer pays Aladdin (ADR-0046 stage 3; 20261229100001_marketplace_central_payment_orders.sql).
--
--   A. SETTINGS  Aladdin's InstaPay account: optional, both parts or neither.
--   B. OFF       with the switch off checkout and the order are the ones of today.
--   C. CHECKOUT  Aladdin's account, percent and methods; the deposit is a share of the products.
--   D. WAITING   the order waits, its stock is held, the showroom neither sees nor hears of it.
--   E. REJECT    48 hours, a new receipt, and the timer that cancels.
--   F. CONFIRM   once, one ledger entry, the showroom's 72 hours start; card uses the same function.
--   G. TERMS     an order follows the terms it was placed with, whatever the switch says later.
--   H. REFUND    money of a cancelled order comes back from Aladdin only.
--   I. ACCESS    permissions, and what is closed to client roles.
--
-- Fixtures (seed): showroom 9c000000-...001 (owner 70000001), buyer 70000009, 55555555 (Administrator), 11111111 (made Super Admin HERE).
create extension if not exists pgtap;

begin;
select no_plan();

update auth.users set email_confirmed_at = now()
  where id in ('70000001-0000-4000-8000-000000000001', '71000005-0000-4000-8000-000000000005', '70000009-0000-4000-8000-000000000009',
    '11111111-1111-4111-8111-111111111111', '55555555-5555-4555-8555-555555555555');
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
select pg_temp.product(current_setting('t.a'), 'wall_panel', 'PANEL', 980);
select public.marketplace_seller_delivery_areas_save(current_setting('t.a')::uuid, '[{"governorate_key":"cairo"}]');
select public.marketplace_seller_delivery_terms_save(current_setting('t.a')::uuid, '{"preparation_days":2}',
  '[{"governorate_key":"cairo","fee_egp":75,"duration_min_days":1,"duration_max_days":3,"next_day_available":true,"next_day_fee_egp":40}]');
select public.marketplace_seller_payment_settings_save(current_setting('t.a')::uuid, '{"cod_enabled":true,"instapay_enabled":true,"instapay_deposit_percent":50,"instapay_full_enabled":true,"instapay_address":"shop@instapay","instapay_account_name":"The Shop"}');
set local session_replication_role = replica;
update public.marketplace_products set status = 'published', published_at = now()
 where id in (current_setting('t.id.PANEL')::uuid);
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

insert into public.admin_role_assignments (user_id, role_id, scope_type, assigned_by)
select '11111111-1111-4111-8111-111111111111', r.id, 'platform', '55555555-5555-4555-8555-555555555555' from public.admin_roles r where r.key = 'super_admin';

create function pg_temp.buyer() returns void language sql as $$ select pg_temp.as_user('70000009-0000-4000-8000-000000000009') $$;
create function pg_temp.seller() returns void language sql as $$ select pg_temp.as_user('70000001-0000-4000-8000-000000000001') $$;
create function pg_temp.admin() returns void language sql as $$ select pg_temp.as_user('55555555-5555-4555-8555-555555555555') $$;
create function pg_temp.super() returns void language sql as $$ select pg_temp.as_user('11111111-1111-4111-8111-111111111111') $$;
create function pg_temp.settings(p jsonb) returns void language sql as $$
  insert into public.marketplace_payment_settings_versions (version, settings, reason) select version + 1, settings || p, 'test' from app.marketplace_payment_settings_current();
$$;
create function pg_temp.prep(p_method text, p_session uuid default null, p_fulfilment text default 'delivery', p_qty text default '10') returns jsonb language sql as $$
  select public.marketplace_checkout_prepare(pg_temp.lines('PANEL', p_qty), p_fulfilment, case when p_fulfilment = 'delivery' then 'a0000000-0000-4000-8000-0000000000c1'::uuid end,
    case when p_fulfilment = 'delivery' then 'standard' end, p_method, p_session);
$$;
create function pg_temp.bytes(p_proof uuid) returns void language plpgsql as $$ -- the storage service took and checked the file
declare v_key text := (select object_key from public.marketplace_payment_proofs where id = p_proof); v_claims text := current_setting('request.jwt.claims');
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform public.media_storage_reserve('marketplace', v_key, 'r2', '70000009-0000-4000-8000-000000000009');
  perform public.media_storage_attest('marketplace', v_key, '70000009-0000-4000-8000-000000000009', 'r2', 900, 'image/png', repeat('e', 64));
  perform set_config('request.jwt.claims', v_claims, true);
end;
$$;
create function pg_temp.place(p_name text, p_method text, p_fulfilment text default 'delivery') returns void language plpgsql as $$ -- t.o.<name> = order id
declare v_q jsonb; v_s uuid; v_proof uuid;
begin
  perform pg_temp.buyer();
  v_q := pg_temp.prep(p_method, null, p_fulfilment); v_s := (v_q ->> 'session_id')::uuid;
  if p_method <> 'cod' then
    v_proof := (public.marketplace_checkout_receipt_request_upload(v_s, 'image/png') ->> 'proof_id')::uuid;
    perform pg_temp.bytes(v_proof);
    perform public.marketplace_checkout_receipt_confirm(v_proof);
    v_q := pg_temp.prep(p_method, v_s, p_fulfilment);
  end if;
  perform public.marketplace_checkout_confirm(v_s, v_q ->> 'quote_hash', 'central-key-' || p_name, null);
  perform set_config('t.o.' || p_name, (select o.id::text from public.marketplace_orders o join public.marketplace_checkout_sessions c on c.confirmed_checkout_id = o.checkout_id where c.id = v_s), true);
end;
$$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('t.o.' || p_name)::uuid $$;
create function pg_temp.st(p_name text) returns text language sql as $$
  select concat_ws(' ', status, payment_status, stock_state) from public.marketplace_orders where id = pg_temp.id(p_name);
$$;
create function pg_temp.proof(p_name text) returns uuid language sql as $$
  select id from public.marketplace_payment_proofs where order_id = pg_temp.id(p_name) and upload_state = 'confirmed' and status <> 'superseded' order by created_at desc, id limit 1;
$$;
create function pg_temp.resubmit(p_name text) returns void language plpgsql as $$
declare v_proof uuid;
begin
  perform pg_temp.buyer();
  v_proof := (public.marketplace_buyer_receipt_resubmit_request_upload(pg_temp.id(p_name), 'image/png') ->> 'proof_id')::uuid;
  update public.marketplace_payment_proofs set created_at = clock_timestamp() where id = v_proof;
  perform pg_temp.bytes(v_proof);
  perform public.marketplace_buyer_receipt_resubmit_confirm(v_proof);
end;
$$;
create function pg_temp.review(p_name text, p_ok boolean) returns jsonb language plpgsql as $$
begin
  perform pg_temp.admin();
  return public.admin_marketplace_receipt_review(pg_temp.id(p_name), pg_temp.proof(p_name), p_ok);
end;
$$;
create function pg_temp.told(p_name text, p_user text) returns text language sql as $$ -- the event types one person was told about this order
  select coalesce(string_agg(replace(event_type, 'marketplace.order.', ''), ' ' order by created_at, event_type), '-') from public.notifications
   where subject_id = pg_temp.id(p_name) and recipient_user_id = p_user::uuid;
$$;
create function pg_temp.ledger(p_name text) returns text language sql as $$
  select coalesce(string_agg(t.kind || ' ' || e.account || ' ' || trim_scale(e.amount_egp), ', ' order by t.idempotency_key, e.id), '-')
    from public.marketplace_ledger_transactions t join public.marketplace_ledger_entries e on e.transaction_id = t.id where t.order_id = pg_temp.id(p_name);
$$;
create function pg_temp.timers(p_name text) returns text language sql as $$
  select coalesce(string_agg(kind, ' ' order by kind), '-') from public.marketplace_timers where subject_id = pg_temp.id(p_name) and state = 'active';
$$;
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql; return 'no error';
exception when others then return sqlerrm;
end;
$$;
create function pg_temp.reserved() returns numeric language sql as $$
  select reserved_after from public.marketplace_stock_movements where seller_organization_id = current_setting('t.a')::uuid order by sequence desc limit 1;
$$;

-- A. SETTINGS
select ok(not (select settings ?| array['instapay_address', 'instapay_account_name'] from app.marketplace_payment_settings_current()), 'the account is not written yet, and the saved version stays valid');
select pg_temp.super();
select set_config('t.s', (select settings::text from app.marketplace_payment_settings_current()), true);
select is(pg_temp.err($$ select public.admin_marketplace_payment_settings_save(current_setting('t.s')::jsonb || '{"instapay_address":"aladdin@instapay"}', 1, 'no name') $$), 'invalid payment settings: instapay_account_name', 'an address without a name');
select is(pg_temp.err($$ select public.admin_marketplace_payment_settings_save(current_setting('t.s')::jsonb || '{"instapay_account_name":"Aladdin"}', 1, 'no address') $$), 'invalid payment settings: instapay_address', 'a name without an address');
select is(pg_temp.err($$ select public.admin_marketplace_payment_settings_save(current_setting('t.s')::jsonb || '{"instapay_address":" a@b ","instapay_account_name":"Aladdin"}', 1, 'spaces') $$), 'invalid payment settings: instapay_address', 'spaces around it');
select is(pg_temp.err($$ select public.admin_marketplace_payment_settings_save(current_setting('t.s')::jsonb || '{"instapay_address":5,"instapay_account_name":"Aladdin"}', 1, 'a number') $$), 'invalid payment settings: instapay_address', 'not text');

-- B. OFF
select pg_temp.buyer();
select is(pg_temp.prep('instapay_full') #> '{quote,payment,instapay}', '{"address":"shop@instapay","account_name":"The Shop"}'::jsonb, 'off: the buyer pays the showroom');
select ok(not (pg_temp.prep('cod') -> 'quote' -> 'payment') ? 'payee', 'off: the quote has no new key');
select is((pg_temp.prep('instapay_deposit') #>> '{quote,payment,pay_now_egp}')::numeric, 4937.50, 'off: half of the total, delivery included (9,800 + 75)');
select pg_temp.place('old', 'instapay_deposit');
select is(pg_temp.st('old'), 'new receipt_submitted pending', 'off: the order is new at once');
select is(pg_temp.timers('old'), 'order_seller_start', 'off: the showroom''s clock runs');
select is((select payment_terms_version from public.marketplace_orders where id = pg_temp.id('old')), null, 'off: not an order of Aladdin''s');
select is(pg_temp.told('old', '70000001-0000-4000-8000-000000000001'), 'placed', 'off: the showroom is told');
select is(pg_temp.told('old', '55555555-5555-4555-8555-555555555555'), '-', 'off: no admin is');

update public.marketplace_platform_settings set central_payment_enabled = true;

-- C. CHECKOUT
select pg_temp.buyer();
select is((select string_agg(k.key, ' ' order by k.key) from jsonb_each(pg_temp.prep('cod') #> '{quote,payment,methods_enabled}') k where k.value not in ('null', 'false')), 'cod', 'no account yet: cash only');
select ok(pg_temp.prep('instapay_full') ->> 'ready' <> 'true', 'and InstaPay is refused');
select pg_temp.settings('{"instapay_address":"aladdin@instapay","instapay_account_name":"Aladdin"}');
select set_config('t.q', pg_temp.prep('instapay_deposit')::text, true);
select is(current_setting('t.q')::jsonb #> '{quote,payment,instapay}', '{"address":"aladdin@instapay","account_name":"Aladdin"}'::jsonb, 'Aladdin''s account, not the showroom''s');
select is(current_setting('t.q')::jsonb #>> '{quote,payment,payee}', 'aladdin', 'the quote says who is paid');
select is((current_setting('t.q')::jsonb #>> '{quote,payment,pay_now_egp}')::numeric, 2940.00, 'the deposit: 30 percent of 9,800, without the delivery fee');
select is((pg_temp.prep('instapay_full') #>> '{quote,payment,pay_now_egp}')::numeric, (pg_temp.prep('instapay_full') #>> '{quote,total_egp}')::numeric, 'in full: the whole total');
select ok(not current_setting('t.q')::jsonb ? '_internal' and not (current_setting('t.q')::jsonb -> 'quote') ? '_internal', 'nothing internal leaves');
select pg_temp.settings('{"deposit_enabled":false}');
select ok(pg_temp.prep('instapay_deposit') ->> 'ready' <> 'true', 'the deposit switched off by the admin');
select pg_temp.settings('{"deposit_enabled":true}');
select set_config('t.h', pg_temp.prep('cod') ->> 'quote_hash', true);
select pg_temp.settings('{"instapay_account_name":"Aladdin Decor"}');
select isnt(pg_temp.prep('cod') ->> 'quote_hash', current_setting('t.h'), 'settings saved meanwhile: the buyer confirms again');
select is(public.marketplace_public_cart(pg_temp.lines('PANEL', '1'), 'cairo', 'new-cairo') #> '{sellers,0,payment_methods,instapay,deposit_percent}', '30'::jsonb, 'the cart shows Aladdin''s percent');
update public.marketplace_stock_locations set supports_pickup = true where organization_id = current_setting('t.a')::uuid;
select pg_temp.settings('{"pickup_enabled":false}');
select is((public.marketplace_public_cart(pg_temp.lines('PANEL', '1'), 'cairo', 'new-cairo') #>> '{sellers,0,pickup_available}')::boolean, false, 'pickup switched off by the admin');
select pg_temp.settings('{"pickup_enabled":true}');
select is((public.marketplace_public_cart(pg_temp.lines('PANEL', '1'), 'cairo', 'new-cairo') #>> '{sellers,0,pickup_available}')::boolean, true, 'and on again');
select ok(pg_temp.prep('cod', null, 'pickup') ->> 'ready' <> 'true' and pg_temp.prep('instapay_deposit', null, 'pickup') ->> 'ready' <> 'true', 'pickup is paid in full beforehand');

-- D. WAITING
select set_config('t.r', pg_temp.reserved()::text, true);
select pg_temp.place('dep', 'instapay_deposit'), pg_temp.place('full', 'instapay_full'), pg_temp.place('cod', 'cod');
select is(pg_temp.st('dep'), 'awaiting_payment receipt_submitted pending', 'a deposit order waits');
select is(pg_temp.st('full'), 'awaiting_payment receipt_submitted pending', 'and one paid in full');
select is(pg_temp.st('cod'), 'new pending pending', 'cash does not wait');
select is(pg_temp.reserved() - current_setting('t.r')::numeric, 30::numeric, 'the stock is held for all three');
select is((select concat_ws(' ', trim_scale(paid_now_egp), deposit_percent, instapay_address, instapay_account_name) from public.marketplace_orders where id = pg_temp.id('dep')),
  '2940 30 aladdin@instapay Aladdin Decor', 'the order keeps the account and percent the buyer agreed to');
select ok((select bool_and(payment_terms_version = (select version from app.marketplace_payment_settings_current())) from public.marketplace_orders where id in (pg_temp.id('dep'), pg_temp.id('cod'))), 'and the settings version, cash too');
select is(pg_temp.timers('dep') || ' / ' || pg_temp.timers('cod'), '- / order_seller_start', 'only the visible order has a clock');
select is(pg_temp.told('dep', '70000001-0000-4000-8000-000000000001'), '-', 'the showroom is told nothing');
select is(pg_temp.told('dep', '55555555-5555-4555-8555-555555555555'), 'receipt_review', 'the reviewer is');
select pg_temp.seller();
select is(pg_temp.err(format('select public.marketplace_seller_order_get_v2(%L)', pg_temp.id('dep'))), 'mp:not_found', 'the showroom cannot open it');
select is(pg_temp.err(format('select public.marketplace_seller_order_get(%L)', pg_temp.id('dep'))), 'mp:not_found', 'nor with the older function');
select ok(pg_temp.err(format('select public.marketplace_seller_order_action(%L, %L, %L)', pg_temp.id('dep'), a, '{}')) <> 'no error', 'nor act on it: ' || a) from unnest(array['accept', 'start_preparing', 'cancel']) a;
select ok(pg_temp.err(format('select public.marketplace_seller_proof_review(%L, true, null)', pg_temp.proof('dep'))) <> 'no error', 'nor review the receipt');
select ok(pg_temp.err(format('select public.marketplace_order_invoice_get(%L)', pg_temp.id('dep'))) <> 'no error', 'nor print an invoice');
select ok(public.marketplace_seller_orders_page_v2(current_setting('t.a')::uuid, null, null, null, null, 50, 0)::text not like '%' || pg_temp.id('dep') || '%'
      and public.marketplace_seller_orders_page_v2(current_setting('t.a')::uuid, null, null, null, null, 50, 0)::text like '%' || pg_temp.id('cod') || '%', 'its list has the cash order only');
select is(app.marketplace_media_can_read((select object_key from public.marketplace_payment_proofs where id = pg_temp.proof('dep'))), false, 'nor see the receipt');
select is(app.marketplace_media_can_read((select object_key from public.marketplace_payment_proofs where id = pg_temp.proof('old'))), true, 'an order paid to the showroom: as before');
select pg_temp.admin();
select is(app.marketplace_media_can_read((select object_key from public.marketplace_payment_proofs where id = pg_temp.proof('dep'))), true, 'the reviewer sees the receipt');
select is(app.marketplace_media_can_read((select object_key from public.marketplace_payment_proofs where id = pg_temp.proof('old'))), false, 'but not one paid to a showroom');
select is(public.admin_marketplace_receipts() -> 'counts', '{"review":2,"waiting":0,"refunds":null}'::jsonb, 'two receipts to review; refunds are not this person''s');
select is((select (x ->> 'amount_egp')::numeric from jsonb_array_elements(public.admin_marketplace_receipts() -> 'items') x where x ->> 'order_id' = pg_temp.id('dep')::text), 2940.00, 'with the amount to look for');
select pg_temp.buyer();
select is(public.marketplace_buyer_order_get_v2(pg_temp.id('dep')) ->> 'status', 'awaiting_payment', 'the buyer sees it waiting');
select is(public.marketplace_buyer_order_get_v2(pg_temp.id('dep')) ->> 'payee', 'aladdin', 'and whom they paid');

-- E. REJECT
select is(pg_temp.review('dep', false) ->> 'replayed', 'false', 'the money did not arrive');
select is(pg_temp.st('dep'), 'awaiting_payment receipt_disputed pending', 'still waiting, still held');
select is(pg_temp.timers('dep'), 'order_receipt_resubmit', '48 hours for a new receipt');
select is(pg_temp.told('dep', '70000009-0000-4000-8000-000000000009') like '%payment_not_received', true, 'the buyer is told');
select is(pg_temp.told('dep', '70000001-0000-4000-8000-000000000001'), '-', 'the showroom is not');
select is(pg_temp.review('dep', false) ->> 'replayed', 'true', 'twice changes nothing');
select set_config('t.p1', pg_temp.proof('dep')::text, true);
select pg_temp.resubmit('dep');
select is(pg_temp.st('dep'), 'awaiting_payment receipt_submitted pending', 'a new receipt');
select is(pg_temp.timers('dep'), '-', 'the 48 hours stop');
select pg_temp.admin();
select is(pg_temp.err(format('select public.admin_marketplace_receipt_review(%L, %L, true)', pg_temp.id('dep'), current_setting('t.p1'))), 'mp:proof_not_reviewable', 'the older image cannot be approved by mistake');
select pg_temp.place('late', 'instapay_full');
select pg_temp.review('late', false);
select public.marketplace_timers_run(200, now() + interval '47 hours');
select is(pg_temp.st('late'), 'awaiting_payment receipt_disputed pending', '47 hours: waiting');
select public.marketplace_timers_run(200, now() + interval '49 hours');
select is(pg_temp.st('late'), 'cancelled not_collected released', '49 hours: cancelled and the stock is free; the last review found no money, so none is owed');
select is(pg_temp.told('late', '70000001-0000-4000-8000-000000000001'), '-', 'the showroom never heard of it');
select pg_temp.seller();
select is(pg_temp.err(format('select public.marketplace_seller_order_get_v2(%L)', pg_temp.id('late'))), 'mp:not_found', 'and cannot open it');

-- F. CONFIRM
select is(pg_temp.err(format('select app.marketplace_payment_confirm(%L, 2939, ''instapay'', ''x'', null)', pg_temp.id('dep'))), 'mp:payment_amount_mismatch', 'another amount is refused');
select is(pg_temp.review('dep', true) ->> 'replayed', 'false', 'the money arrived');
select is(pg_temp.st('dep'), 'new receipt_accepted pending', 'the showroom gets the order');
select is(pg_temp.ledger('dep'), 'deposit platform_cash 2940, deposit buyer_held -2940', 'one ledger entry');
select is(pg_temp.timers('dep'), 'order_seller_start', 'its clock starts');
select ok((select started_at >= (select payment_confirmed_at from public.marketplace_orders where id = pg_temp.id('dep')) and expires_at = started_at + interval '72 hours'
             from public.marketplace_timers where subject_id = pg_temp.id('dep') and kind = 'order_seller_start' and state = 'active'), 'from the confirmation');
select is(pg_temp.told('dep', '70000001-0000-4000-8000-000000000001'), 'placed', 'now the showroom is told');
select is(pg_temp.told('dep', '70000009-0000-4000-8000-000000000009') like '%payment_confirmed%', true, 'and the buyer');
select is(pg_temp.review('dep', true) ->> 'replayed', 'true', 'approving twice');
select is(pg_temp.ledger('dep'), 'deposit platform_cash 2940, deposit buyer_held -2940', 'posts once');
select is(app.marketplace_payment_confirm(pg_temp.id('full'), (select paid_now_egp from public.marketplace_orders where id = pg_temp.id('full')), 'card', 'txn-1', null) ->> 'replayed', 'false', 'a card payment uses the same function');
select is(pg_temp.st('full'), 'new collected pending', 'and is collected in full');
select matches(pg_temp.ledger('full'), '^collect platform_cash (\d+), collect buyer_held -\1$', 'one entry for the whole amount');
select is(app.marketplace_payment_confirm(pg_temp.id('full'), (select paid_now_egp from public.marketplace_orders where id = pg_temp.id('full')), 'card', 'txn-1', null) ->> 'replayed', 'true', 'a webhook sent twice');
select is(pg_temp.err(format('select app.marketplace_payment_confirm(%L, 1, ''card'', ''x'', null)', pg_temp.id(n))), 'mp:invalid_transition', 'not for ' || n) from unnest(array['cod', 'old']) n;
select pg_temp.seller();
select set_config('t.d', public.marketplace_seller_order_get_v2(pg_temp.id('dep'))::text, true);
select is(current_setting('t.d')::jsonb ->> 'payee', 'aladdin', 'the showroom sees who was paid');
select ok(current_setting('t.d') not like '%aladdin@instapay%' and current_setting('t.d') not like '%' || pg_temp.proof('dep') || '%' and current_setting('t.d') not like '%receipt_disputed%'
      and current_setting('t.d') not like '%receipt_resubmitted%', 'but no account, receipt or dispute');
select is(app.marketplace_media_can_read((select object_key from public.marketplace_payment_proofs where id = pg_temp.proof('dep'))), false, 'nor the image');
select ok(pg_temp.err(format('select public.marketplace_seller_proof_review(%L, false, ''no'')', pg_temp.proof('dep'))) <> 'no error', 'nor may it judge the receipt');

-- G. TERMS
select pg_temp.place('mid', 'instapay_full');
update public.marketplace_platform_settings set central_payment_enabled = false;
select is(pg_temp.review('mid', true) ->> 'replayed', 'false', 'switched off meanwhile: still reviewed by Aladdin');
select is(pg_temp.st('mid'), 'new collected pending', 'and still goes to the showroom');
update public.marketplace_platform_settings set central_payment_enabled = true;
select pg_temp.seller();
select ok(public.marketplace_seller_order_get_v2(pg_temp.id('old'))::text like '%shop@instapay%', 'switched on: the older order still belongs to the showroom');

-- H. REFUND
select pg_temp.buyer();
select public.marketplace_buyer_order_cancel_v2(pg_temp.id('dep'), null, 'I changed my mind');
select is(pg_temp.st('dep'), 'cancelled refund_due released', 'the buyer cancels a confirmed order');
select is(pg_temp.err(format('select public.marketplace_payment_complaint_file(%L, ''transfer_made'', ''please send it'')', pg_temp.id('dep'))), 'mp:complaint_not_allowed', 'there is no complaint against the showroom');
select pg_temp.seller();
select ok(pg_temp.err(format('select public.marketplace_seller_cancel_refund_record(%L, ''REF-1'')', pg_temp.id('dep'))) <> 'no error', 'the showroom cannot say it sent the money');
select ok(not (public.marketplace_seller_order_get_v2(pg_temp.id('dep')) -> 'actions')::text like '%refund%', 'nor is it asked to');
select pg_temp.admin();
select is(pg_temp.err(format('select public.admin_marketplace_order_refund(%L, true, ''IP-77'')', pg_temp.id('dep'))), 'mp:not_permitted', 'an Administrator does not send money');
select pg_temp.super();
select is(public.admin_marketplace_receipts('refunds') -> 'counts' ->> 'refunds', '1', 'one to send');
select is(pg_temp.err(format('select public.admin_marketplace_order_refund(%L, true, '' '')', pg_temp.id('dep'))), 'mp:reference_required', 'a transfer number is required');
select is(pg_temp.err(format('select public.admin_marketplace_order_refund(%L, false)', pg_temp.id('dep'))), 'mp:invalid_transition', 'money that was confirmed cannot be "not found"');
select is(public.admin_marketplace_order_refund(pg_temp.id('dep'), true, 'IP-77') ->> 'replayed', 'false', 'sent');
select is(pg_temp.st('dep'), 'cancelled refunded released', 'refunded');
select is(public.admin_marketplace_order_refund(pg_temp.id('dep'), true, 'IP-77') ->> 'replayed', 'true', 'twice');
select is(pg_temp.ledger('dep'), 'refund buyer_held 2940, refund platform_cash -2940, deposit platform_cash 2940, deposit buyer_held -2940', 'nothing of the buyer is left with Aladdin');
select is(pg_temp.told('dep', '70000009-0000-4000-8000-000000000009') like '%refund_paid', true, 'the buyer has the number');
select pg_temp.place('found', 'instapay_full'), pg_temp.place('never', 'instapay_full');
select public.marketplace_buyer_order_cancel_v2(pg_temp.id(n), null, 'I changed my mind') from unnest(array['found', 'never']) n;
select is(pg_temp.told('never', '11111111-1111-4111-8111-111111111111') like '%refund_due%', true, 'the person who sends money back is told');
select is(pg_temp.st('found'), 'cancelled refund_due released', 'cancelled before anyone looked');
select is(pg_temp.err(format('select app.marketplace_payment_confirm(%L, %s, ''card'', ''x'', null)', pg_temp.id('found'), (select paid_now_egp from public.marketplace_orders where id = pg_temp.id('found')))), 'mp:invalid_transition', 'too late to confirm');
select pg_temp.super();
select public.admin_marketplace_order_refund(pg_temp.id('found'), true, 'IP-78');
select is(public.admin_marketplace_order_refund(pg_temp.id('never'), false) ->> 'replayed', 'false', 'no transfer was found');
select is(pg_temp.st('never') || ' ' || pg_temp.ledger('never'), 'cancelled not_collected released -', 'closed, and nothing in the ledger');
select is(pg_temp.told('never', '70000009-0000-4000-8000-000000000009') like '%refund_not_found%', true, 'the buyer is told');
select is((select count(*)::int || ' ' || trim_scale(sum(e.amount_egp) filter (where e.account = 'buyer_held')) from public.marketplace_ledger_entries e join public.marketplace_ledger_transactions t on t.id = e.transaction_id where t.order_id = pg_temp.id('found')), '4 0', 'in and out are both written');
select is(public.admin_marketplace_receipts('refunds') -> 'total', '0'::jsonb, 'nothing left');

-- I. ACCESS
select pg_temp.buyer();
select is(pg_temp.err('select public.admin_marketplace_receipts()'), 'mp:not_permitted', 'a buyer reads no list');
select is(pg_temp.err(format('select public.admin_marketplace_receipt_review(%L, %L, true)', pg_temp.id('found'), pg_temp.proof('found'))), 'mp:not_permitted', 'and approves nothing');
select is((select array_agg(rp.permission_key || ' ' || r.key order by rp.permission_key, r.key) from public.admin_role_permissions rp join public.admin_roles r on r.id = rp.role_id where rp.permission_key in ('marketplace_receipts.review', 'marketplace_payouts.manage')),
  array['marketplace_payouts.manage super_admin', 'marketplace_receipts.review administrator', 'marketplace_receipts.review super_admin'], 'who holds the two permissions');
select ok(not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) r(role), pg_proc p where p.pronamespace = 'app'::regnamespace
   and p.proname in ('marketplace_payment_confirm', 'marketplace_payment_ledger_in', 'marketplace_order_hidden_from_seller', 'marketplace_seller_sees_order', 'marketplace_receipt_admin_can_read', 'marketplace_pickup_offered')
   and has_function_privilege(r.role, p.oid, 'EXECUTE')), 'no client role confirms a payment');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('admin_marketplace_receipts', 'admin_marketplace_receipt_review', 'admin_marketplace_order_refund')
   and has_function_privilege('anon', p.oid, 'EXECUTE')), 'anon calls none of the admin functions');
select is((select sum(amount_egp) from public.marketplace_ledger_entries), 0::numeric, 'the ledger sums to zero');

select * from finish();
rollback;
