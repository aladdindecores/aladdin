-- pgTAP: delivering an order paid to Aladdin (ADR-0046 stage 4; 20261230102001_marketplace_central_delivery_flow.sql).
-- The numbers are the ones of the approved design: products 9,800, delivery 200, total 10,000, deposit 2,940.
--
--   A. ROLE      a courier sees their trips and nothing else.
--   B. TRIP      ready, assigned, picked up, code, delivered; the money follows.
--   C. CODE      only the buyer sees it; five wrong ones block it.
--   D. ATTEMPTS  two for no answer, one for a refusal, then back to the showroom.
--   E. SHOWROOM  its own delivery and pickup, with the same code.
--   F. CANCEL    until ready for the buyer; a cancelled order takes its trip with it.
--   G. CASH      stays on the courier until an admin confirms.
--   H. RETURNS   a return is a trip too.
--   I. OTHERS    an order paid to the showroom works as before.
--   J. ACCESS    closed to every client role; who may call what.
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
create function pg_temp.a_return(p_name text, p_qty integer, p_status text default 'approved') returns uuid language plpgsql as $$
declare v_id uuid := gen_random_uuid(); o public.marketplace_orders := pg_temp.ord(p_name);
begin
  insert into public.marketplace_return_requests (id, order_id, buyer_user_id, seller_organization_id, kind, claim_type, reason_label_ar, reason_label_en, remedy, return_shipping_payer, idempotency_key, seller_due_at, status, money_reason)
  values (v_id, o.id, o.buyer_user_id, o.seller_organization_id, 'return', 'general', 'سبب', 'Reason', 'refund', 'buyer', 'return-' || v_id, now() + interval '3 days', p_status, 'change_mind');
  insert into public.marketplace_return_items (return_id, order_item_id, quantity) select v_id, i.id, p_qty from public.marketplace_order_items i where i.order_id = o.id;
  return v_id;
end;
$$;

update public.marketplace_platform_settings set central_payment_enabled = true;
select pg_temp.settings('{"instapay_address":"aladdin@instapay","instapay_account_name":"Aladdin","refused_cash_limit":0}');

update public.marketplace_stock_locations set supports_pickup = true where organization_id = current_setting('t.a')::uuid;

-- Two couriers, and somebody who is not one.
insert into public.admin_role_assignments (user_id, role_id, scope_type, assigned_by)
select u, r.id, 'platform', '55555555-5555-4555-8555-555555555555' from public.admin_roles r,
  unnest(array['44444444-4444-4444-8444-444444444444', '33333333-3333-4333-8333-333333333333']::uuid[]) u where r.key = 'courier';
create function pg_temp.courier() returns void language sql as $$ select pg_temp.as_user('44444444-4444-4444-8444-444444444444') $$;
create function pg_temp.courier2() returns void language sql as $$ select pg_temp.as_user('33333333-3333-4333-8333-333333333333') $$;
create function pg_temp.act(p_name text, p_action text, p_payload jsonb default '{}') returns jsonb language plpgsql as $$
begin
  perform pg_temp.seller();
  return public.marketplace_seller_order_action(pg_temp.id(p_name), p_action, p_payload);
end;
$$;
create function pg_temp.ready(p_name text, p_method text, p_mode text default 'aladdin') returns void language plpgsql as $$ -- by the real steps, up to ready
begin
  perform pg_temp.place(p_name, p_method, case p_mode when 'pickup' then 'pickup' else 'delivery' end);
  if p_method <> 'cod' then perform pg_temp.review(p_name, true); end if;
  if p_mode = 'seller' then
    set local session_replication_role = replica;
    update public.marketplace_orders set delivery_basis = delivery_basis || '{"mode":"self"}' where id = pg_temp.id(p_name);
    set local session_replication_role = origin;
  end if;
  perform pg_temp.act(p_name, 'start_preparing');
  perform pg_temp.act(p_name, 'mark_ready');
end;
$$;
create function pg_temp.assign(p_name text, p_courier text default '44444444-4444-4444-8444-444444444444') returns void language plpgsql as $$
begin
  perform pg_temp.admin();
  perform public.admin_marketplace_trip_assign(pg_temp.id(p_name), null, p_courier::uuid);
end;
$$;
create function pg_temp.job(p_name text) returns uuid language sql as $$
  select id from public.marketplace_courier_jobs where order_id = pg_temp.id(p_name) order by closed_at is not null, state = 'cancelled' limit 1;
$$;
create function pg_temp.jobs(p_name text) returns text language sql as $$
  select string_agg(concat_ws(' ', state, attempts, fail_reason), ', ' order by state = 'cancelled' desc) from public.marketplace_courier_jobs where order_id = pg_temp.id(p_name);
$$;
create function pg_temp.step(p_name text, p_step text, p_code text default null) returns jsonb language plpgsql as $$
begin
  perform pg_temp.courier();
  return public.marketplace_courier_step(pg_temp.job(p_name), p_step, p_code);
end;
$$;
create function pg_temp.code(p_name text) returns text language sql as $$ select code from public.marketplace_order_handovers where order_id = pg_temp.id(p_name) $$;
create function pg_temp.wrong(p_name text) returns text language sql as $$ select lpad(((pg_temp.code(p_name)::int + 1) % 10000)::text, 4, '0') $$;
create function pg_temp.next_day(p_name text) returns void language sql as $$ -- the promised day has come
  update public.marketplace_order_handovers set next_attempt_on = (now() at time zone 'Africa/Cairo')::date where order_id = pg_temp.id(p_name);
$$;
create function pg_temp.doc(p_name text, p_for text) returns jsonb language sql as $$ select app.marketplace_order_document_v2(pg_temp.id(p_name), p_for) $$;
create function pg_temp.buttons(p_name text, p_for text) returns text language sql as $$
  select string_agg(x, ' ' order by n) from jsonb_array_elements_text(pg_temp.doc(p_name, p_for) -> 'actions') with ordinality a(x, n) where x not in ('file_complaint');
$$;

-- A. ROLE
select pg_temp.courier();
select is((select array_agg(rp.permission_key) from public.admin_role_permissions rp join public.admin_roles r on r.id = rp.role_id where r.key = 'courier'), array['marketplace_delivery.deliver'], 'a courier may deliver and nothing else');
select ok(not app.is_platform('support') and not app.is_admin_staff(), 'the legacy staff checks do not count a courier');
select is(pg_temp.err('select public.admin_marketplace_couriers()'), 'mp:not_permitted', 'a courier does not see the page of the admin');
select is(public.marketplace_courier_board() -> 'trips', '[]'::jsonb, 'no trips yet');
select pg_temp.admin();
select ok(app.is_platform('support') and app.is_platform('administrator'), 'the other roles keep their checks');
select ok(app.admin_can_wield_role((select id from public.admin_roles where key = 'courier'), 80, app.admin_permissions_of('55555555-5555-4555-8555-555555555555'), false), 'an Administrator can invite a courier');
select pg_temp.buyer();
select is(pg_temp.err('select public.marketplace_courier_board()'), 'mp:not_permitted', 'a buyer has no courier page');

-- B. TRIP
select pg_temp.ready('cash', 'cod');
select is(pg_temp.st('cash'), 'ready pending deducted', 'ready, and it waits');
select is(pg_temp.buttons('cash', 'seller'), 'cancel', 'the showroom has nothing to press: our courier takes it');
select is(pg_temp.told('cash', '55555555-5555-4555-8555-555555555555'), 'courier_needed', 'the admin is told');
select is((select count(*)::int from unnest(array['mark_shipped', 'mark_delivered', 'mark_delivery_failed', 'collect_payment']) a where pg_temp.err(format('select pg_temp.act(''cash'', %L)', a)) = 'mp:invalid_transition'), 4, 'and it cannot report the courier''s work');
select pg_temp.admin();
select is((select concat_ws(' ', x ->> 'kind', trim_scale((x ->> 'collect_egp')::numeric), x #>> '{buyer,phone}') from jsonb_array_elements(public.admin_marketplace_couriers() -> 'waiting') x where (x ->> 'order_id')::uuid = pg_temp.id('cash')), 'delivery 10000', 'it waits on the couriers page');
select is(pg_temp.err(format('select public.admin_marketplace_trip_assign(%L, null, %L)', pg_temp.id('cash'), '70000009-0000-4000-8000-000000000009')), 'mp:courier_unavailable', 'only a courier can be chosen');
select pg_temp.assign('cash', '33333333-3333-4333-8333-333333333333');
select pg_temp.assign('cash'), pg_temp.assign('cash');
select is(pg_temp.jobs('cash'), 'cancelled 0, assigned 0', 'moved to another courier; choosing the same one again changes nothing');
select is((select string_agg(event_type, ' ' order by created_at, event_type) from public.notifications where subject_id = pg_temp.id('cash') and recipient_user_id = '33333333-3333-4333-8333-333333333333'), 'marketplace.courier.trip marketplace.courier.trip_cancelled', 'the first courier knows');
select pg_temp.courier2();
select is(pg_temp.err(format('select public.marketplace_courier_step(%L, ''picked_up'')', pg_temp.job('cash'))), 'mp:not_found', 'somebody else''s trip');
select pg_temp.courier();
select is((select concat_ws(' ', t ->> 'state', trim_scale((t ->> 'collect_egp')::numeric), t #>> '{buyer,phone}', t #>> '{items,0,quantity}') from jsonb_array_elements(public.marketplace_courier_board() -> 'trips') t), 'assigned 10000 +201999000009 10', 'the courier reads what to take, to whom and how much to collect');
select is(pg_temp.err('select pg_temp.step(''cash'', ''delivered'', ''1234'')'), 'mp:invalid_transition', 'not before it is picked up');
select is(pg_temp.step('cash', 'picked_up'), '{"ok":true}'::jsonb, 'picked up');
select is(pg_temp.step('cash', 'picked_up'), '{"ok":true}'::jsonb, 'pressed twice');
select is(pg_temp.st('cash'), 'shipped pending deducted', 'on its way');
select is(pg_temp.told('cash', '70000009-0000-4000-8000-000000000009'), 'on_the_way preparing', 'the buyer is told');
select is(pg_temp.step('cash', 'delivered', pg_temp.code('cash')), '{"ok":true}'::jsonb, 'the right code');
select is(pg_temp.st('cash'), 'delivered collected deducted', 'delivered, and the cash is collected in the same step');
select is(pg_temp.acc('cash'), '{"courier_cash":10000,"seller_payable":-9310,"commission_income":-490,"delivery_income":-200}'::jsonb, 'the money of the design');
select is((select courier_user_id from public.marketplace_ledger_entries e join public.marketplace_ledger_transactions t on t.id = e.transaction_id where t.order_id = pg_temp.id('cash') and e.account = 'courier_cash')::text, '44444444-4444-4444-8444-444444444444', 'on the courier who took it');
select is(pg_temp.step('cash', 'delivered', '0000'), '{"ok":true}'::jsonb, 'pressed again after it was done');
select is(pg_temp.jobs('cash'), 'cancelled 0, done 0', 'the trip is over');
select matches(pg_temp.told('cash', '70000001-0000-4000-8000-000000000001'), 'delivered_to_buyer', 'the showroom is told');
select is(pg_temp.buttons('cash', 'seller'), null, 'nothing left to press');

-- C. CODE
select pg_temp.ready('dep', 'instapay_deposit');
select ok(not exists (select 1 from public.marketplace_order_handovers where order_id = pg_temp.id('dep')), 'no code while the order is at the showroom');
select pg_temp.assign('dep'), pg_temp.step('dep', 'picked_up');
select is(pg_temp.doc('dep', 'buyer') #>> '{handover,code}', pg_temp.code('dep'), 'the buyer sees the code');
select is((select concat_ws(' ', trim_scale((h ->> 'collect_egp')::numeric), h ->> 'by', h ->> 'trip') from (select pg_temp.doc('dep', 'buyer') -> 'handover' h) x), '7060 aladdin picked_up', 'and what is left to pay');
select ok(not (pg_temp.doc('dep', 'seller') -> 'handover' ? 'code') and not (pg_temp.doc('dep', 'admin') -> 'handover' ? 'code'), 'the showroom and the admin do not');
select pg_temp.courier();
select unalike(public.marketplace_courier_board()::text, '%"code"%', 'nor the courier');
select pg_temp.admin();
select unalike(public.admin_marketplace_couriers()::text, '%"code"%', 'nor the couriers page');
select is(pg_temp.err(format('select app.marketplace_order_apply(%L, ''mark_delivered'', ''courier'', null, null)', pg_temp.id('dep'))), 'mp:code_required', 'the state machine itself refuses without a code');
select is(pg_temp.step('dep', 'delivered', '12'), '{"ok":false,"code":"code_wrong","tries_left":5}'::jsonb, 'too short: not counted');
select is(pg_temp.step('dep', 'delivered', pg_temp.wrong('dep')), '{"ok":false,"code":"code_wrong","tries_left":4}'::jsonb, 'wrong: counted');
select pg_temp.step('dep', 'delivered', pg_temp.wrong('dep')), pg_temp.step('dep', 'delivered', pg_temp.wrong('dep')), pg_temp.step('dep', 'delivered', pg_temp.wrong('dep'));
select is(pg_temp.step('dep', 'delivered', pg_temp.wrong('dep')), '{"ok":false,"code":"code_blocked"}'::jsonb, 'the fifth blocks it');
select is(pg_temp.step('dep', 'delivered', pg_temp.code('dep')), '{"ok":false,"code":"code_blocked"}'::jsonb, 'then even the right one does not work');
select is(pg_temp.st('dep'), 'shipped receipt_accepted deducted', 'still on its way');
select ok(not (pg_temp.doc('dep', 'buyer') -> 'handover' ? 'code') and (pg_temp.doc('dep', 'buyer') #>> '{handover,code_blocked}')::boolean, 'the buyer sees that it stopped');
select matches(pg_temp.told('dep', '55555555-5555-4555-8555-555555555555'), 'code_blocked', 'the admin is told');
select set_config('t.old', pg_temp.code('dep'), true);
select pg_temp.courier();
select is(pg_temp.err(format('select public.admin_marketplace_order_code_new(%L)', pg_temp.id('dep'))), 'mp:not_permitted', 'a courier cannot make a code');
select pg_temp.admin();
select is(jsonb_array_length(public.admin_marketplace_couriers() -> 'blocked'), 1, 'the blocked code is on the page');
select lives_ok(format('select public.admin_marketplace_order_code_new(%L)', pg_temp.id('dep')), 'a new code');
select is(jsonb_array_length(public.admin_marketplace_couriers() -> 'blocked'), 0, 'and it is off the page');
select matches(pg_temp.told('dep', '70000009-0000-4000-8000-000000000009'), 'new_code', 'the buyer is told');
select ok(not exists (select 1 from public.notifications n where n.subject_id = pg_temp.id('dep') and (n.content::text || n.params::text) ~ ('(^|[^0-9])(' || pg_temp.code('dep') || '|' || current_setting('t.old') || ')([^0-9]|$)')), 'no notification carries a code');
select ok(not exists (select 1 from public.marketplace_order_events e where e.order_id = pg_temp.id('dep') and coalesce(e.payload::text, '') || coalesce(e.note, '') ~ pg_temp.code('dep')), 'no event carries it');
select is(pg_temp.step('dep', 'delivered', translate(pg_temp.code('dep'), '0123456789', '٠١٢٣٤٥٦٧٨٩')), '{"ok":true}'::jsonb, 'typed in Arabic digits');
select is(pg_temp.st('dep'), 'delivered collected deducted', 'the rest of the deposit order is collected');
select is(pg_temp.acc('dep'), '{"platform_cash":2940,"courier_cash":7060,"seller_payable":-9310,"commission_income":-490,"delivery_income":-200}'::jsonb, 'deposit with Aladdin, the rest with the courier');

-- D. ATTEMPTS
select pg_temp.ready('two', 'cod');
select pg_temp.assign('two'), pg_temp.step('two', 'picked_up'), pg_temp.step('two', 'no_answer');
select is(pg_temp.st('two') || ', ' || pg_temp.jobs('two'), 'shipped pending deducted, picked_up 1 no_answer', 'no answer: it stays with the courier');
select is((pg_temp.doc('two', 'buyer') #>> '{handover,next_attempt_on}')::date, (now() at time zone 'Africa/Cairo')::date + 1, 'a new date, tomorrow');
select matches(pg_temp.told('two', '70000009-0000-4000-8000-000000000009'), 'second_attempt', 'the buyer is told');
select is(pg_temp.err('select pg_temp.step(''two'', ''no_answer'')'), 'mp:attempt_too_early', 'the second attempt is not today');
select pg_temp.next_day('two'), pg_temp.step('two', 'no_answer');
select is(pg_temp.st('two') || ', ' || pg_temp.jobs('two'), 'delivery_failed not_collected deducted, bringing_back 2 not_received', 'the second time it goes back');
select matches(pg_temp.told('two', '70000001-0000-4000-8000-000000000001'), 'coming_back', 'the showroom is told');
select is(pg_temp.err('select pg_temp.act(''two'', ''mark_returned_to_stock'')'), 'mp:invalid_transition', 'the courier reports its return, not the showroom');
select pg_temp.step('two', 'brought_back');
select is(pg_temp.st('two') || ', ' || pg_temp.jobs('two'), 'returned not_collected restocked, failed 2 not_received', 'back in the showroom''s stock');
select is(pg_temp.acc('two') ->> 'courier_cash', null, 'no cash was taken');
select pg_temp.ready('no', 'instapay_full');
select pg_temp.assign('no'), pg_temp.step('no', 'picked_up'), pg_temp.step('no', 'refused');
select is(pg_temp.st('no') || ', ' || pg_temp.jobs('no'), 'delivery_failed collected deducted, bringing_back 1 refused', 'a refusal has no second attempt');
select pg_temp.assign('no', '33333333-3333-4333-8333-333333333333');
select is(pg_temp.jobs('no'), 'cancelled 1 refused, bringing_back 1 refused', 'an open trip moves to another courier at the point it is at');

-- E. SHOWROOM
select pg_temp.ready('self', 'cod', 'seller');
select is(pg_temp.buttons('self', 'seller'), 'mark_shipped cancel', 'it takes the order itself');
select pg_temp.act('self', 'mark_shipped');
select is(pg_temp.err(format('select pg_temp.assign(%L)', 'self')), 'mp:invalid_transition', 'our courier is not sent');
select is(pg_temp.act('self', 'mark_delivered') -> 'handover_result' ->> 'code', 'code_wrong', 'not without the code');
select is(pg_temp.act('self', 'mark_delivered', jsonb_build_object('code', pg_temp.wrong('self'))) -> 'handover_result', '{"ok":false,"code":"code_wrong","tries_left":4}'::jsonb, 'a wrong one is counted');
select pg_temp.act('self', 'mark_delivery_failed', '{"reason":"no_answer"}');
select is(pg_temp.st('self'), 'shipped pending deducted', 'the same two attempts');
select is(pg_temp.act('self', 'mark_delivered', jsonb_build_object('code', pg_temp.code('self'))) ->> 'status', 'delivered', 'delivered on the second');
select is(pg_temp.acc('self'), '{"seller_payable":490,"commission_income":-490}'::jsonb, 'it holds the cash and owes the commission');
select pg_temp.ready('self2', 'cod', 'seller');
select pg_temp.act('self2', 'mark_shipped'), pg_temp.act('self2', 'mark_delivery_failed', '{"reason":"refused"}');
select is(pg_temp.buttons('self2', 'seller'), 'mark_returned_to_stock', 'refused: the goods come back');
select is(pg_temp.act('self2', 'mark_returned_to_stock') ->> 'status', 'returned', 'and are in stock again');

select pg_temp.ready('pick', 'instapay_full', 'pickup');
select is(pg_temp.buttons('pick', 'seller'), 'mark_delivered cancel mark_delivery_failed', 'pickup: hand it over, or not collected');
select is(pg_temp.doc('pick', 'buyer') #>> '{handover,code}', pg_temp.code('pick'), 'the pickup code is there when the order is ready');
select is(pg_temp.act('pick', 'mark_delivered', jsonb_build_object('code', pg_temp.code('pick'))) ->> 'status', 'delivered', 'handed over');
select is(pg_temp.acc('pick') ->> 'seller_payable', '-9310', 'and shared');
select pg_temp.ready('pick2', 'instapay_full', 'pickup');
select is(pg_temp.act('pick2', 'mark_delivery_failed') ->> 'status', 'returned', 'not collected: it never left the showroom');

-- F. CANCEL
select pg_temp.place('c1', 'cod');
select pg_temp.act('c1', 'start_preparing');
select is(pg_temp.buttons('c1', 'buyer'), 'cancel', 'the buyer may cancel while it is prepared');
select pg_temp.buyer();
select is(public.marketplace_buyer_order_cancel_v2(pg_temp.id('c1'), null, null) ->> 'status', 'cancelled', 'and it is cancelled');
select is(pg_temp.st('c1'), 'cancelled not_collected released', 'the stock is free again');
select pg_temp.ready('c2', 'cod');
select is(pg_temp.buttons('c2', 'buyer'), null, 'not when it is ready');
select pg_temp.buyer();
select is(pg_temp.err(format('select public.marketplace_buyer_order_cancel_v2(%L, null, null)', pg_temp.id('c2'))), 'mp:invalid_transition', 'and the database agrees');
select pg_temp.assign('c2'), pg_temp.act('c2', 'cancel', '{"message":"The product is damaged"}');
select is(pg_temp.st('c2') || ', ' || pg_temp.jobs('c2'), 'cancelled not_collected restocked, cancelled 0', 'the showroom cancels: the trip goes too');
select is(pg_temp.told('c2', '44444444-4444-4444-8444-444444444444'), 'marketplace.courier.trip marketplace.courier.trip_cancelled', 'the courier is told');

-- G. CASH
select pg_temp.courier();
select is(trim_scale((public.marketplace_courier_board() ->> 'cash_egp')::numeric)::text, '17060', 'what the courier carries');
select is(trim_scale((public.marketplace_courier_cash_handed() ->> 'amount_egp')::numeric)::text, '17060', 'says it was handed over');
select is(pg_temp.err('select public.marketplace_courier_cash_handed()'), 'mp:nothing_to_hand', 'once');
select is(trim_scale((public.marketplace_courier_board() ->> 'cash_egp')::numeric)::text, '17060', 'it stays on the courier');
select is(pg_temp.err(format('select public.admin_marketplace_cash_review(%L, true)', (select id from public.marketplace_cash_handovers where state = 'said'))), 'mp:not_permitted', 'who cannot confirm it');
select pg_temp.admin();
select lives_ok(format('select public.admin_marketplace_cash_review(%L, false)', (select id from public.marketplace_cash_handovers where state = 'said')), 'the admin did not receive it');
select is(trim_scale(app.marketplace_ledger_courier_cash('44444444-4444-4444-8444-444444444444'))::text, '17060', 'then nothing changes');
select pg_temp.courier();
select public.marketplace_courier_cash_handed();
select set_config('t.h', (select id::text from public.marketplace_cash_handovers where state = 'said'), true);
select pg_temp.admin();
select is((select trim_scale((c #>> '{handed,amount_egp}')::numeric)::text from jsonb_array_elements(public.admin_marketplace_couriers() -> 'couriers') c where c ->> 'user_id' = '44444444-4444-4444-8444-444444444444'), '17060', 'the page asks to count it');
select lives_ok(format('select public.admin_marketplace_cash_review(%L, true)', current_setting('t.h')), 'received');
select is(app.marketplace_ledger_courier_cash('44444444-4444-4444-8444-444444444444')::int, 0, 'the courier carries nothing');
select is((select string_agg(e.account || ' ' || trim_scale(e.amount_egp), ', ' order by e.id) from public.marketplace_ledger_transactions t join public.marketplace_ledger_entries e on e.transaction_id = t.id where t.idempotency_key = 'handover:' || current_setting('t.h')), 'platform_cash 17060, courier_cash -17060', 'Aladdin has it');
select is(pg_temp.err(format('select public.admin_marketplace_cash_review(%L, true)', current_setting('t.h'))), 'mp:invalid_transition', 'once');
insert into public.admin_role_assignments (user_id, role_id, scope_type, assigned_by) select '55555555-5555-4555-8555-555555555555', id, 'platform', '11111111-1111-4111-8111-111111111111' from public.admin_roles where key = 'courier';
insert into public.marketplace_couriers (user_id, display_name) values ('55555555-5555-4555-8555-555555555555', 'Both');
insert into public.marketplace_cash_handovers (id, courier_user_id, amount_egp) values ('c0000000-0000-4000-8000-000000000001', '55555555-5555-4555-8555-555555555555', 10);
select is(pg_temp.err('select public.admin_marketplace_cash_review(''c0000000-0000-4000-8000-000000000001'', true)'), 'mp:own_cash', 'nobody confirms their own cash');

-- the list of couriers
select lives_ok($$select public.admin_marketplace_courier_set('33333333-3333-4333-8333-333333333333', 'Kareem', '+201000000001', false)$$, 'a courier is stopped');
select pg_temp.ready('stop', 'cod');
select is(pg_temp.err('select pg_temp.assign(''stop'', ''33333333-3333-4333-8333-333333333333'')'), 'mp:courier_unavailable', 'and gets no new trips');
select pg_temp.admin();
select is(pg_temp.err('select public.admin_marketplace_courier_set(''33333333-3333-4333-8333-333333333333'', ''K'', null, true)'), 'mp:invalid_payload', 'a name is needed');
select is(pg_temp.err('select public.admin_marketplace_courier_set(''70000009-0000-4000-8000-000000000009'', ''Buyer'', null, true)'), 'mp:courier_unavailable', 'the role comes first');

-- H. RETURNS
select set_config('t.r', pg_temp.a_return('dep', 2)::text, true);
select pg_temp.admin();
select is((select concat_ws(' ', x ->> 'kind', x ->> 'collect_egp', x #>> '{items,0,quantity}') from jsonb_array_elements(public.admin_marketplace_couriers() -> 'waiting') x where x ->> 'return_id' = current_setting('t.r')), 'return 0 2', 'an approved return waits for a courier');
select lives_ok(format('select public.admin_marketplace_trip_assign(%L, %L, %L)', pg_temp.id('dep'), current_setting('t.r'), '44444444-4444-4444-8444-444444444444'), 'and gets one');
create function pg_temp.rstep(p_step text) returns jsonb language plpgsql as $$
begin
  perform pg_temp.courier();
  return public.marketplace_courier_step((select id from public.marketplace_courier_jobs where return_id = current_setting('t.r')::uuid), p_step);
end;
$$;
select pg_temp.rstep('no_answer');
select is((select concat_ws(' ', state, attempts) from public.marketplace_courier_jobs where return_id = current_setting('t.r')::uuid), 'assigned 1', 'nobody home: another day');
select is(pg_temp.err('select pg_temp.rstep(''brought_back'')'), 'mp:invalid_transition', 'first take it');
select pg_temp.rstep('picked_up'), pg_temp.rstep('brought_back');
select is((select state from public.marketplace_courier_jobs where return_id = current_setting('t.r')::uuid), 'done', 'then bring it');

-- I. OTHERS
update public.marketplace_platform_settings set central_payment_enabled = false;
select pg_temp.place('old', 'cod');
select pg_temp.act('old', 'start_preparing'), pg_temp.act('old', 'mark_ready');
select is(pg_temp.buttons('old', 'seller'), 'mark_shipped cancel', 'an order paid to the showroom has its old buttons');
select pg_temp.act('old', 'mark_shipped'), pg_temp.act('old', 'mark_delivered'), pg_temp.act('old', 'collect_payment');
select is(pg_temp.st('old'), 'delivered collected deducted', 'no code, no courier');
select ok(pg_temp.doc('old', 'buyer') -> 'handover' = 'null'::jsonb and pg_temp.ledger('old') = '-', 'and no money of Aladdin');
select matches(pg_temp.told('old', '70000009-0000-4000-8000-000000000009'), 'shipped', 'the old message');

-- J. ACCESS
select is((select count(*)::int from unnest(array['anon', 'authenticated', 'service_role']) r(role), unnest(array['marketplace_order_handovers', 'marketplace_cash_handovers']) t(name),
  unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p(priv) where has_table_privilege(r.role, 'public.' || t.name, p.priv)), 0, 'no client role reads the codes or the cash');
select is((select string_agg(p.proname, ' ' order by p.proname) from pg_proc p where p.pronamespace = 'app'::regnamespace
   and p.proname in ('marketplace_is_courier', 'marketplace_courier_notify', 'marketplace_handover_code_new', 'marketplace_delivery_follow', 'marketplace_order_hand_over', 'marketplace_order_not_delivered',
     'marketplace_order_actions_central', 'marketplace_order_handover_json', 'marketplace_seller_hand_over', 'marketplace_trip_json', 'marketplace_job_assign')
   and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute'))), null, 'the inner functions are closed');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
   and p.proname in ('marketplace_courier_board', 'marketplace_courier_step', 'marketplace_courier_cash_handed', 'admin_marketplace_couriers', 'admin_marketplace_trip_assign',
     'admin_marketplace_courier_set', 'admin_marketplace_cash_review', 'admin_marketplace_order_code_new')
   and has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')), 8, 'the pages'' functions are for signed-in people only');
select pg_temp.seller();
select is((select count(*)::int from unnest(array['admin_marketplace_couriers()', 'marketplace_courier_cash_handed()', 'admin_marketplace_order_code_new(null)', 'admin_marketplace_cash_review(null, true)',
  'admin_marketplace_trip_assign(null, null, null)', 'admin_marketplace_courier_set(null, null, null, true)']) f where pg_temp.err('select public.' || f) = 'mp:not_permitted'), 6, 'a showroom may call none of them');

select * from finish();
rollback;
