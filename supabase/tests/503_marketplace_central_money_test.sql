-- pgTAP: the money of an order paid to Aladdin (ADR-0046; 20261230095001_marketplace_central_money.sql).
-- The numbers are the ones of the approved design: products 9,800, delivery 200, commission 5% (490), return shipping 200.
--
--   A. SHARE     what a delivered order gives its showroom, by who delivers and how it was paid.
--   B. SETTLE    the ledger after a delivery; nothing of the buyer is left.
--   C. RETURN    every deduction setting and every bearer, before and after the exception.
--   D. PART      a part of an order, twice: the commission adds up.
--   E. REFUSED   prepaid and cash, by who delivers.
--   F. PAYDAY    hold + the first account day after it.
--   G. HOOKS     checkout asks before it offers cash, and says what a change of mind costs.
--   H. ACCESS    closed to every client role.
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


-- An order at a given point, made directly: the flows that lead there have their own tests.
create function pg_temp.made(p_name text, p_method text, p_mode text default 'aladdin', p_status text default 'delivered', p_settings jsonb default '{}', p_basis jsonb default '{}')
returns void language plpgsql as $$
declare v_id uuid;
begin
  if p_settings <> '{}' then perform pg_temp.settings(p_settings); end if;
  perform pg_temp.place(p_name, p_method, case p_mode when 'pickup' then 'pickup' else 'delivery' end);
  v_id := pg_temp.id(p_name);
  if p_method <> 'cod' then perform pg_temp.review(p_name, true); end if;
  perform set_config('app.marketplace_order_apply', 'on', true);
  set local session_replication_role = replica;
  update public.marketplace_orders set status = p_status, stock_state = 'deducted', delivered_at = case when p_status = 'delivered' then now() end,
         delivery_basis = case when p_mode = 'pickup' then null else delivery_basis || jsonb_build_object('mode', p_mode) || p_basis end where id = v_id;
  set local session_replication_role = origin;
  perform set_config('app.marketplace_order_apply', 'off', true);
  if p_status = 'delivered' then perform app.marketplace_order_settle(v_id, '55555555-5555-4555-8555-555555555555', null); end if;
end;
$$;
create function pg_temp.ord(p_name text) returns public.marketplace_orders language sql as $$ select o from public.marketplace_orders o where id = pg_temp.id(p_name) $$;
create function pg_temp.acc(p_name text) returns jsonb language sql as $$ -- the sum of each account for one order, zeros left out
  select coalesce(jsonb_object_agg(a, s), '{}') from (select e.account a, trim_scale(sum(e.amount_egp)) s from public.marketplace_ledger_transactions t
    join public.marketplace_ledger_entries e on e.transaction_id = t.id where t.order_id = pg_temp.id(p_name) group by 1 having sum(e.amount_egp) <> 0) x;
$$;
create function pg_temp.q(p_name text, p_reason text, p_full boolean default false, p_bearer text default null) returns text language sql as $$
  select concat_ws(' ', trim_scale((q ->> 'refund_egp')::numeric), trim_scale((q ->> 'deducted_egp')::numeric), q ->> 'bearer', trim_scale((q ->> 'borne_egp')::numeric))
    from app.marketplace_refund_quote(pg_temp.id(p_name), null, p_reason, p_full, p_bearer) q;
$$;
create function pg_temp.back(p_name text, p_reason text, p_full boolean default false, p_bearer text default null) returns text language sql as $$
  select trim_scale((app.marketplace_refund_post(pg_temp.id(p_name), null, p_reason, p_full, p_bearer, 'return:' || p_name, null, null) ->> 'refund_egp')::numeric)::text;
$$;
create function pg_temp.a_return(p_name text, p_qty integer) returns uuid language plpgsql as $$
declare v_id uuid := gen_random_uuid(); o public.marketplace_orders := pg_temp.ord(p_name);
begin
  insert into public.marketplace_return_requests (id, order_id, buyer_user_id, seller_organization_id, kind, claim_type, reason_label_ar, reason_label_en, remedy, return_shipping_payer, idempotency_key, seller_due_at, status)
  values (v_id, o.id, o.buyer_user_id, o.seller_organization_id, 'return', 'general', 'سبب', 'Reason', 'refund', 'buyer', 'return-' || v_id, now() + interval '3 days', 'received');
  insert into public.marketplace_return_items (return_id, order_item_id, quantity) select v_id, i.id, p_qty from public.marketplace_order_items i where i.order_id = o.id;
  return v_id;
end;
$$;

update public.marketplace_platform_settings set central_payment_enabled = true;
select pg_temp.settings('{"instapay_address":"aladdin@instapay","instapay_account_name":"Aladdin"}');

update public.marketplace_stock_locations set supports_pickup = true where organization_id = current_setting('t.a')::uuid;

-- A + B. SHARE AND SETTLE
select pg_temp.made('a_cod', 'cod'), pg_temp.made('a_full', 'instapay_full'), pg_temp.made('s_full', 'instapay_full', 'self'),
       pg_temp.made('s_dep', 'instapay_deposit', 'self'), pg_temp.made('s_cod', 'cod', 'self'), pg_temp.made('a_dep', 'instapay_deposit'), pg_temp.made('pick', 'instapay_full', 'pickup');
select is((select concat_ws(' ', trim_scale(subtotal_egp), trim_scale(delivery_fee_egp), trim_scale(total_egp)) from public.marketplace_orders where id = pg_temp.id('a_cod')), '9800 200 10000', 'the order of the design');
select is(array(select trim_scale(app.marketplace_order_seller_net(pg_temp.id(n)))::text from unnest(array['a_cod', 'a_full', 'a_dep', 's_full', 's_dep', 's_cod', 'pick']) with ordinality x(n, i) order by i),
  array['9310', '9310', '9310', '9510', '2450', '-490', '9310'], 'what each case gives the showroom');
select is(array(select trim_scale((app.marketplace_order_share(pg_temp.ord(n)) ->> 'net_egp')::numeric)::text from unnest(array['a_cod', 'a_full', 'a_dep', 's_full', 's_dep', 's_cod', 'pick']) with ordinality x(n, i) order by i),
  array['9310', '9310', '9310', '9510', '2450', '-490', '9310'], 'the screen says the same');
select is(pg_temp.acc('a_cod'), '{"courier_cash":10000,"seller_payable":-9310,"commission_income":-490,"delivery_income":-200}'::jsonb, 'cash with the courier');
select is(pg_temp.acc('a_dep'), '{"platform_cash":2940,"courier_cash":7060,"seller_payable":-9310,"commission_income":-490,"delivery_income":-200}'::jsonb, 'a deposit, and the rest with the courier');
select is(pg_temp.acc('s_dep'), '{"platform_cash":2940,"seller_payable":-2450,"commission_income":-490}'::jsonb, 'a deposit, and the rest with the showroom');
select is(pg_temp.acc('pick'), '{"platform_cash":9800,"seller_payable":-9310,"commission_income":-490}'::jsonb, 'picked up');
select app.marketplace_order_settle(pg_temp.id('a_cod'), '55555555-5555-4555-8555-555555555555', null);
select is(pg_temp.acc('a_cod') ->> 'courier_cash', '10000', 'settled twice, counted once');
select pg_temp.made('open', 'cod', 'aladdin', 'shipped');
select is(pg_temp.err(format('select app.marketplace_order_settle(%L, null, null)', pg_temp.id('open'))), 'mp:invalid_transition', 'not before it is delivered');
select pg_temp.made('offer', 'instapay_full', 'aladdin', 'delivered', '{}', '{"borne_by":"seller"}');
select is((app.marketplace_order_share(pg_temp.ord('offer')) ->> 'free_delivery_egp')::numeric, 200::numeric, 'a showroom offer carried by our courier is taken off its share');
select pg_temp.made('zero', 'cod', 'aladdin', 'delivered', '{"commission_percent":0}');
select is(pg_temp.acc('zero'), '{"courier_cash":10000,"seller_payable":-9800,"delivery_income":-200}'::jsonb, 'no commission');
select pg_temp.settings('{"commission_percent":5}');
select is(trim_scale(app.marketplace_order_seller_net(pg_temp.id('a_cod')))::text, '9310', 'an old order keeps its own terms');

-- C. RETURNS: refund, deducted, bearer, what the bearer pays
select is(array(select pg_temp.q('a_full', r) from unnest(array['change_mind', 'defect', 'damage', 'late']) r), array['9600 400 aladdin 0', '10000 0 seller 400', '10000 0 aladdin 400', '10000 0 aladdin 400'], 'our courier, first settings');
select is(array(select pg_temp.q('s_full', r) from unnest(array['change_mind', 'defect', 'damage', 'late']) r), array['9600 400 seller 0', '10000 0 seller 400', '10000 0 seller 400', '10000 0 seller 400'], 'the showroom delivered');
select is(pg_temp.q('a_full', 'change_mind', true), '10000 0 aladdin 400', 'the exception: everything back');
select is(pg_temp.q('a_full', 'change_mind', true, 'seller'), '10000 0 seller 400', 'and the showroom pays it');
select is(pg_temp.q('pick', 'change_mind'), '9800 0 aladdin 0', 'picked up: there is no shipping');
select pg_temp.made('ret_only', 'instapay_full', 'aladdin', 'delivered', '{"change_mind_deduct":"return_only"}'), pg_temp.made('ret_none', 'instapay_full', 'aladdin', 'delivered', '{"change_mind_deduct":"none"}');
select is(pg_temp.q('ret_only', 'change_mind') || ', ' || pg_temp.q('ret_none', 'change_mind'), '9800 200 aladdin 200, 10000 0 aladdin 400', 'the other two settings');
select pg_temp.settings('{"change_mind_deduct":"both"}');

select is(pg_temp.back('a_full', 'change_mind'), '9600', 'change of mind');
select is(pg_temp.acc('a_full'), '{"platform_cash":10000,"buyer_held":-9600,"delivery_income":-400}'::jsonb, 'the showroom is out of it, and both trips are paid');
select app.marketplace_refund_sent(pg_temp.id('a_full'), 'refund:a_full', 9600, false, null, 'IP-1');
select is(pg_temp.acc('a_full'), '{"platform_cash":400,"delivery_income":-400}'::jsonb, 'after the refund Aladdin holds the 400');
select is(app.marketplace_order_buyer_held(pg_temp.id('a_full')), 0::numeric, 'nothing of the buyer is left');
select pg_temp.back('a_dep', 'defect');
select is(pg_temp.acc('a_dep'), '{"platform_cash":2940,"courier_cash":7060,"buyer_held":-10000,"seller_payable":400,"delivery_income":-400}'::jsonb, 'a defect: the showroom owes both trips');
select pg_temp.back('ret_none', 'damage');
select is(pg_temp.acc('ret_none'), '{"platform_cash":10000,"buyer_held":-10000,"delivery_income":-400,"shipping_cost":400}'::jsonb, 'damaged on the way: Aladdin pays its own shipping');
select pg_temp.back('s_cod', 'change_mind');
select is(pg_temp.acc('s_cod'), '{"seller_payable":9600,"buyer_held":-9600}'::jsonb, 'the showroom holds the buyer''s cash and owes it back');
select pg_temp.back('s_full', 'defect', false, 'aladdin');
select is(pg_temp.acc('s_full'), '{"platform_cash":10000,"buyer_held":-10000,"seller_payable":-400,"shipping_cost":400}'::jsonb, 'Aladdin pays the showroom for its two trips');
select app.marketplace_refund_sent(pg_temp.id('s_cod'), 'refund:s_cod', 9600, true, null, null);
select is(pg_temp.acc('s_cod'), '{}'::jsonb, 'paid back from the showroom''s own cash: nobody owes anything');

-- D. A PART, TWICE
select pg_temp.made('part', 'instapay_full');
select set_config('t.r1', pg_temp.a_return('part', 3)::text, true);
select is((select concat_ws(' ', trim_scale((q ->> 'products_egp')::numeric), trim_scale((q ->> 'commission_egp')::numeric), trim_scale((q ->> 'refund_egp')::numeric), trim_scale((q ->> 'delivery_egp')::numeric))
  from app.marketplace_refund_quote(pg_temp.id('part'), current_setting('t.r1')::uuid, 'change_mind') q), '2940 147 2740 0', 'three of ten: the first delivery was used, only the way back is deducted');
select app.marketplace_refund_post(pg_temp.id('part'), current_setting('t.r1')::uuid, 'change_mind', false, null, 'return:' || current_setting('t.r1'), null, null);
select is(trim_scale(app.marketplace_order_seller_net(pg_temp.id('part')))::text, '6517', 'the showroom keeps its share of the other seven');
update public.marketplace_return_requests set status = 'refunded', closed_at = now() where id = current_setting('t.r1')::uuid; -- one open return at a time
select set_config('t.r2', pg_temp.a_return('part', 7)::text, true);
select app.marketplace_refund_post(pg_temp.id('part'), current_setting('t.r2')::uuid, 'defect', false, 'aladdin', 'return:' || current_setting('t.r2'), null, null);
select is(trim_scale(app.marketplace_order_seller_net(pg_temp.id('part')))::text, '0', 'all ten came back: nothing is left for it');
select is(pg_temp.acc('part') ? 'commission_income', false, 'nor for our commission');

-- E. REFUSED
select pg_temp.made('ref_full', 'instapay_full', 'aladdin', 'shipped'), pg_temp.made('ref_cod', 'cod', 'aladdin', 'shipped'), pg_temp.made('ref_self', 'instapay_deposit', 'self', 'shipped'),
       pg_temp.made('ref_scod', 'cod', 'self', 'shipped', '{"refused_bearer":"aladdin"}');
select is(array(select pg_temp.q(n, 'refused') from unnest(array['ref_full', 'ref_cod', 'ref_self', 'ref_scod']) with ordinality x(n, i) order by i),
  array['9800 200 aladdin 0', '0 0 aladdin 200', '2740 200 seller 0', '0 0 aladdin 200'], 'the delivery is taken from what was paid');
select pg_temp.back(n, 'refused') from unnest(array['ref_full', 'ref_cod', 'ref_self', 'ref_scod']) n;
select is(pg_temp.acc('ref_full'), '{"platform_cash":10000,"buyer_held":-9800,"delivery_income":-200}'::jsonb, 'prepaid');
select is(pg_temp.acc('ref_cod'), '{"delivery_income":-200,"shipping_cost":200}'::jsonb, 'cash: we pay our own trip');
select is(pg_temp.acc('ref_self'), '{"platform_cash":2940,"buyer_held":-2740,"seller_payable":-200}'::jsonb, 'the showroom is paid for its trip');
select is(pg_temp.acc('ref_scod'), '{"seller_payable":-200,"shipping_cost":200}'::jsonb, 'and by Aladdin when the settings say so');

-- F. PAYDAY (27 December 2026 is a Sunday)
create function pg_temp.pay(p jsonb) returns text language sql as $$ select app.marketplace_payday('2026-12-27 12:00+02', '{"hold_days":14}'::jsonb || p)::text $$;
select is(array[pg_temp.pay('{"payout_cycle":"weekly_thursday"}'), pg_temp.pay('{"payout_cycle":"daily"}'), pg_temp.pay('{"payout_cycle":"twice_monthly"}'), pg_temp.pay('{"payout_cycle":"monthly"}'), pg_temp.pay('{"payout_cycle":"daily","hold_days":0}')],
  array['2027-01-14', '2027-01-11', '2027-01-15', '2027-02-01', '2026-12-28'], '14 days, then the first account day after them');
select is(app.marketplace_payday('2026-12-27 23:30+00', '{"hold_days":0,"payout_cycle":"daily"}')::text, '2026-12-29', 'the day is the day in Cairo');
select is(app.marketplace_order_open_case(pg_temp.id('part')) and not app.marketplace_order_open_case(pg_temp.id('a_cod')), true, 'an open return holds the money');

-- G. HOOKS AND THE SCREENS
select pg_temp.buyer();
select is(pg_temp.prep('cod') #> '{quote,payment,change_mind}', '{"delivery_egp":200,"return_shipping_egp":200}'::jsonb, 'before confirming, the buyer sees what a change of mind costs');
select is((public.marketplace_buyer_order_get_v2(pg_temp.id('a_cod')) #>> '{money,change_mind,refund_egp}')::numeric, 9600::numeric, 'and on the order');
select ok(not (public.marketplace_buyer_order_get_v2(pg_temp.id('a_cod')) -> 'money') ? 'share', 'but never the showroom''s share');
select pg_temp.seller();
select is((public.marketplace_seller_order_get_v2(pg_temp.id('a_cod')) #>> '{money,share,net_egp}')::numeric, 9310::numeric, 'the showroom sees its share');
create or replace function app.marketplace_buyer_cash_stopped(p_buyer uuid) returns boolean language sql stable security definer set search_path = '' as $$ select true $$;
select pg_temp.buyer();
select is(pg_temp.prep('instapay_full') #> '{quote,payment,methods_enabled,cod}', 'false'::jsonb, 'a buyer whose cash is stopped');
create or replace function app.marketplace_buyer_cash_stopped(p_buyer uuid) returns boolean language sql stable security definer set search_path = '' as $$ select false $$;
create or replace function app.marketplace_showroom_stop(p_org uuid) returns text language sql stable security definer set search_path = '' as $$ select 'cash'::text $$;
select is((select string_agg(k.key, ' ' order by k.key) from jsonb_each(pg_temp.prep('instapay_full') #> '{quote,payment,methods_enabled}') k where k.value not in ('null', 'false')), 'instapay_full', 'a showroom whose cash is stopped: no cash and no deposit');
create or replace function app.marketplace_showroom_stop(p_org uuid) returns text language sql stable security definer set search_path = '' as $$ select 'all'::text $$;
select is(pg_temp.err($$ select pg_temp.prep('instapay_full') $$), 'mp:seller_not_ready', 'or that sells nothing');

-- H. ACCESS
select is((select count(*)::int from unnest(array['anon', 'authenticated', 'service_role']) r(role), unnest(array['marketplace_couriers', 'marketplace_courier_jobs']) t(name),
  unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p(priv) where has_table_privilege(r.role, 'public.' || t.name, p.priv)), 0, 'no client role reads or writes couriers or jobs');
select ok(not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) r(role), pg_proc p where p.pronamespace = 'app'::regnamespace
   and p.proname in ('marketplace_order_settle', 'marketplace_refund_quote', 'marketplace_refund_post', 'marketplace_refund_sent', 'marketplace_money_post', 'marketplace_order_seller_net', 'marketplace_order_share', 'marketplace_order_refused')
   and has_function_privilege(r.role, p.oid, 'EXECUTE')), 'no client role moves money');
select is((select sum(amount_egp) from public.marketplace_ledger_entries), 0::numeric, 'the ledger sums to zero');

select * from finish();
rollback;
