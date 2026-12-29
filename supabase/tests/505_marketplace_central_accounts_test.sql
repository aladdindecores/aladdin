-- pgTAP: the account between Aladdin and a showroom (ADR-0046; 20261230110001_marketplace_central_accounts.sql).
-- Orders of 9,800 + 200 delivery, commission 5%: 9,310 for the showroom with our courier, -490 when it delivers and collects the cash.
--
--   A. PAYDAY    nothing is paid early; one payout for several orders; an open return holds its order.
--   B. ACCOUNT   the payout goes to the showroom's own account, or waits.
--   C. TWICE     two admins, and the same request again.
--   D. AFTER     a return posted after the payout becomes a new amount.
--   E. DEDUCT    auto-deduct on and off, a net debt, equal sums.
--   F. DEBT      the receipt, its review, a refused one.
--   G. STOP      the limit, the date, each action, the daily warning.
--   H. ACCESS    a showroom sees its own account only.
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

alter table public.marketplace_settlements add column n bigint generated always as identity; -- rows of one transaction share their time
-- What this file adds: orders delivered some days ago, and short answers.
create function pg_temp.ago(p_name text, p_days integer) returns void language plpgsql as $$ -- delivered and settled p_days ago
begin
  set local session_replication_role = replica;
  update public.marketplace_orders set delivered_at = now() - make_interval(days => p_days) where id = pg_temp.id(p_name);
  update public.marketplace_ledger_transactions set created_at = now() - make_interval(days => p_days) where order_id = pg_temp.id(p_name);
  set local session_replication_role = origin;
end;
$$;
create function pg_temp.s(variadic p text[]) returns text language sql as $$ -- the named sums of showroom A
  select string_agg(coalesce(trim_scale((app.marketplace_account_sums(current_setting('t.a')::uuid) ->> k)::numeric)::text, '-'), ' ' order by n) from unnest(p) with ordinality x(k, n);
$$;
create function pg_temp.item(p_name text) returns text language sql as $$
  select concat_ws(' ', state, trim_scale(amount_egp)) from app.marketplace_account_items(current_setting('t.a')::uuid) where order_id = pg_temp.id(p_name);
$$;
create function pg_temp.pay(p_amount numeric, p_key text, p_ref text default 'IP-100') returns text language plpgsql as $$
begin
  perform pg_temp.super();
  return pg_temp.err(format('select public.admin_marketplace_payout(%L, %s, %L, %L)', current_setting('t.a'), p_amount, p_ref, 'payout-key-' || p_key));
end;
$$;
create function pg_temp.covers(p_dir text) returns text language sql as $$ -- the last settlement: amount, state, what it took
  select concat_ws(' ', trim_scale(s.amount_egp), s.state, (select string_agg(trim_scale(o.amount_egp)::text, ' ' order by o.amount_egp desc) from public.marketplace_settlement_orders o where o.settlement_id = s.id))
    from public.marketplace_settlements s where s.direction = p_dir order by s.n desc limit 1;
$$;
create function pg_temp.receipt(p_amount numeric) returns text language plpgsql as $$ -- the showroom uploads its transfer receipt
declare v_id uuid; v_key text; v_claims text;
begin
  perform pg_temp.seller();
  v_id := (public.marketplace_seller_debt_receipt_request_upload(current_setting('t.a')::uuid, 'image/png') ->> 'proof_id')::uuid;
  perform set_config('t.proof', v_id::text, true);
  select object_key into v_key from public.marketplace_payment_proofs where id = v_id;
  v_claims := current_setting('request.jwt.claims');
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform public.media_storage_reserve('marketplace', v_key, 'r2', '70000001-0000-4000-8000-000000000001');
  perform public.media_storage_attest('marketplace', v_key, '70000001-0000-4000-8000-000000000001', 'r2', 900, 'image/png', repeat('e', 64));
  perform set_config('request.jwt.claims', v_claims, true);
  return pg_temp.err(format('select public.marketplace_seller_debt_receipt_confirm(%L, %s)', v_id, p_amount));
end;
$$;
create function pg_temp.look(p_received boolean) returns text language plpgsql as $$
begin
  perform pg_temp.super();
  return pg_temp.err(format('select public.admin_marketplace_debt_review((select id from public.marketplace_settlements where direction = ''debt'' order by n desc limit 1), %L)', p_received));
end;
$$;
create function pg_temp.heard(p_user text) returns text language sql as $$
  select coalesce(string_agg(replace(event_type, 'marketplace.account.', ''), ' ' order by event_type), '-') from public.notifications where recipient_user_id = p_user::uuid and event_type like 'marketplace.account.%';
$$;
create function pg_temp.agrees() returns boolean language sql as $$ -- what is left on the orders + pending receipts is what the ledger says
  select app.marketplace_ledger_seller_balance(current_setting('t.a')::uuid)
       = coalesce((select sum(amount_egp) from app.marketplace_account_items(current_setting('t.a')::uuid)), 0)
       - coalesce((select sum(amount_egp) from public.marketplace_settlements where state = 'pending'), 0);
$$;

-- A. PAYDAY
select pg_temp.settings('{"payout_cycle":"daily","hold_days":14}');
select pg_temp.made('one', 'cod'), pg_temp.made('two', 'instapay_full'), pg_temp.made('new', 'cod');
select pg_temp.ago('one', 20), pg_temp.ago('two', 20), pg_temp.ago('new', 14);
select is(array[pg_temp.item('one'), pg_temp.item('two'), pg_temp.item('new')], array['ready 9310', 'ready 9310', 'waiting 9310'], '14 days are not over on day 14');
select pg_temp.ago('new', 15);
select is(pg_temp.item('new'), 'ready 9310', 'they are on day 15');
select pg_temp.ago('new', 14);
select is(pg_temp.s('ready_egp', 'waiting_egp', 'payout_egp', 'debt_egp'), '18620 9310 18620 0', 'the sums');
select set_config('t.r', pg_temp.a_return('two', 1)::text, true);
select is(pg_temp.item('two') || ', ' || pg_temp.s('payout_egp', 'held_egp'), 'held 9310, 9310 9310', 'an open return holds its order only');
update public.marketplace_return_requests set status = 'cancelled', closed_at = now() where id = current_setting('t.r')::uuid;

-- B. ACCOUNT
update public.marketplace_seller_payment_settings set instapay_enabled = false, instapay_full_enabled = false, instapay_address = null, instapay_account_name = null where seller_organization_id = current_setting('t.a')::uuid;
select is(pg_temp.pay(18620, 'none'), 'mp:payout_account_missing', 'no account: it waits');
select pg_temp.super();
select is((select a ->> 'payout_account' from jsonb_array_elements(public.admin_marketplace_accounts('pay') -> 'accounts') a), null, 'and the admin sees why');
select pg_temp.seller();
select is(pg_temp.err($$ select public.marketplace_seller_payout_account_save(current_setting('t.a')::uuid, ' ', 'The Shop') $$), 'mp:instapay_address_required', 'an empty address');
select is(public.marketplace_seller_payout_account_save(current_setting('t.a')::uuid, ' shop@instapay ', 'The Shop') -> 'payout_account', '{"address":"shop@instapay","name":"The Shop"}'::jsonb, 'the showroom writes its account');
select is(pg_temp.pay(18620, 'noref', ' '), 'mp:reference_required', 'a transfer has a number');
select is(pg_temp.pay(9310, 'part'), 'mp:amount_changed', 'not another amount');

-- C. TWICE
select is(pg_temp.pay(18620, 'first'), 'no error', 'one payout for two orders');
select is(pg_temp.covers('payout'), '18620 confirmed 9310 9310', 'and it names both');
select is(pg_temp.pay(18620, 'second'), 'mp:amount_changed', 'the second admin pays nothing');
select is(pg_temp.pay(18620, 'first'), 'no error', 'the same request again is the same payout');
select is(pg_temp.pay(100, 'first'), 'mp:idempotency_conflict', 'but not with another amount');
select is((select count(*)::int from public.marketplace_settlements), 1, 'one row');
select is((select string_agg(e.account || ' ' || trim_scale(e.amount_egp), ', ' order by e.id) from public.marketplace_ledger_transactions t join public.marketplace_ledger_entries e on e.transaction_id = t.id where t.kind = 'payout'), 'seller_payable 18620, platform_cash -18620', 'the ledger');
select is(pg_temp.s('ready_egp', 'waiting_egp', 'settled_egp'), '0 9310 18620', 'what is left');
select is(pg_temp.heard('70000001-0000-4000-8000-000000000001'), 'payout_sent', 'the showroom is told');
select ok(pg_temp.agrees(), 'the account and the ledger agree');

-- D. AFTER THE PAYOUT
select pg_temp.back('one', 'defect');
select is(pg_temp.item('one'), 'owed -9710', 'a defect after the payout: its share and both trips');
select ok((select pay_on > app.marketplace_account_today() from app.marketplace_account_items(current_setting('t.a')::uuid) where order_id = pg_temp.id('one')), 'due on the next account day, not on the old one');
select is(pg_temp.s('ready_egp', 'waiting_egp', 'debt_egp'), '0 9310 9710', 'it is owed until something is due');
select ok(pg_temp.agrees(), 'still agree');

-- E. DEDUCT
select pg_temp.ago('new', 20);
select is(pg_temp.s('ready_egp', 'owed_egp', 'payout_egp', 'debt_egp'), '9310 9710 0 400', 'a net debt');
select is(pg_temp.pay(0, 'close'), 'mp:amount_changed', 'a net debt is not closed with zero');
select pg_temp.settings('{"auto_deduct":false}');
select is(pg_temp.s('payout_egp', 'debt_egp'), '9310 9710', 'without auto-deduct both stand');
select is(pg_temp.pay(9310, 'whole'), 'no error', 'and the payout is whole');
select is(pg_temp.covers('payout'), '9310 confirmed 9310', 'the debt is untouched');
select pg_temp.settings('{"auto_deduct":true}');
select pg_temp.made('three', 'instapay_full'), pg_temp.made('four', 'instapay_full');
select pg_temp.ago('three', 20), pg_temp.ago('four', 20);
select is(pg_temp.pay(8910, 'net'), 'no error', 'two orders less what it owes');
select is(pg_temp.covers('payout'), '8910 confirmed 9310 9310 -9710', 'one transfer, three orders');
select is(pg_temp.s('ready_egp', 'owed_egp', 'debt_egp'), '0 0 0', 'nothing is left');
select ok(pg_temp.agrees(), 'still agree');
-- equal sums: 490 owed, 490 due
select pg_temp.made('own', 'cod', 'self'), pg_temp.made('eq', 'instapay_full');
select pg_temp.ago('own', 20), pg_temp.ago('eq', 20);
select app.marketplace_money_post('return', pg_temp.id('eq'), 'test:eq', jsonb_build_array(jsonb_build_object('account', 'seller_payable', 'seller', current_setting('t.a'), 'amount', 8820), jsonb_build_object('account', 'buyer_held', 'amount', -8820)), null, null);
select pg_temp.ago('eq', 20);
select is(pg_temp.s('ready_egp', 'owed_egp', 'payout_egp', 'debt_egp'), '490 490 0 0', 'equal sums');
select is(pg_temp.pay(0, 'equal', null), 'no error', 'closed without a transfer');
select is(pg_temp.covers('payout'), '0 confirmed 490 -490', 'both orders are done');
select is((select count(*)::int from public.marketplace_ledger_transactions where kind = 'payout'), 3, 'and no ledger entry for it');
select is(pg_temp.pay(0, 'again', null), 'mp:amount_changed', 'nothing to close twice');

-- F. DEBT
select pg_temp.seller();
select is(pg_temp.err($$ select public.marketplace_seller_debt_receipt_request_upload(current_setting('t.a')::uuid, 'image/png') $$), 'mp:nothing_owed', 'nothing owed, no receipt');
select pg_temp.made('d1', 'cod', 'self'), pg_temp.made('d2', 'cod', 'self');
select pg_temp.ago('d1', 17), pg_temp.ago('d2', 16);
select is(pg_temp.s('debt_egp'), '980', 'two commissions');
select is(pg_temp.receipt(1000), 'mp:amount_changed', 'not more than it owes');
select is(pg_temp.receipt(980), 'no error', 'the receipt is sent');
select is(pg_temp.covers('debt'), '980 pending -490 -490', 'and waits');
select is(pg_temp.s('debt_egp', 'pending_egp'), '0 980', 'it is not asked for twice');
select is(pg_temp.err(format('select public.marketplace_seller_debt_receipt_confirm(%L, 980)', current_setting('t.proof'))), 'no error', 'sending it again changes nothing');
select is(pg_temp.err($$ select public.marketplace_seller_debt_receipt_request_upload(current_setting('t.a')::uuid, 'image/png') $$), 'mp:receipt_pending', 'one receipt at a time');
select is(pg_temp.heard('11111111-1111-4111-8111-111111111111'), 'debt_receipt', 'the Super Admin is told');
select is((select app.marketplace_media_can_read(object_key) from public.marketplace_payment_proofs where id = current_setting('t.proof')::uuid), true, 'the showroom sees its receipt');
select is((select count(*)::int from app.marketplace_media_cleanup_rows() c join public.marketplace_payment_proofs p on p.object_key = c.key where p.id = current_setting('t.proof')::uuid), 0, 'the cleanup leaves it');
select is(pg_temp.look(false), 'no error', 'the money did not arrive');
select is(pg_temp.s('debt_egp', 'pending_egp'), '980 0', 'it is owed again');
select is(pg_temp.look(true), 'mp:invalid_transition', 'a refused receipt stays refused');
select is(pg_temp.receipt(700), 'no error', 'a part of it');
select is(pg_temp.covers('debt'), '700 pending -210 -490', 'the oldest first');
select is(pg_temp.look(true), 'no error', 'it arrived');
select is(pg_temp.look(true), 'no error', 'twice is once');
select is(pg_temp.s('debt_egp', 'pending_egp'), '280 0', 'the rest is still owed');
select is((select string_agg(e.account || ' ' || trim_scale(e.amount_egp), ', ' order by e.id) from public.marketplace_ledger_transactions t join public.marketplace_ledger_entries e on e.transaction_id = t.id where t.kind = 'debt'), 'platform_cash 700, seller_payable -700', 'the ledger');
select ok(pg_temp.agrees(), 'still agree');

-- G. STOP
create function pg_temp.stop(p jsonb) returns text language sql volatile as $$
  select pg_temp.settings(p);
  select coalesce(app.marketplace_showroom_stop(current_setting('t.a')::uuid), '-');
$$;
select is(pg_temp.stop('{"owed_grace_days":7,"max_owed_egp":280,"owed_action":"stop_cash"}'), '-', 'at the limit, in time');
select is(pg_temp.stop('{"max_owed_egp":279}'), 'cash', 'over the limit');
select is(pg_temp.stop('{"owed_action":"stop_selling"}'), 'all', 'no new orders');
select is(pg_temp.stop('{"owed_action":"notice"}'), '-', 'a notice only');
select is(pg_temp.stop('{"owed_action":"stop_cash","max_owed_egp":2000,"owed_grace_days":0}'), 'cash', 'late');
select pg_temp.buyer();
select is(pg_temp.prep('instapay_full') #> '{quote,payment,methods_enabled,cod}', 'false'::jsonb, 'checkout offers no cash there');
select is(pg_temp.receipt(280), 'no error', 'the showroom pays');
select is(coalesce(app.marketplace_showroom_stop(current_setting('t.a')::uuid), '-'), '-', 'a receipt under review pauses the date');
select is(pg_temp.stop('{"max_owed_egp":100}'), 'cash', 'but not the limit');
select pg_temp.look(false);
select pg_temp.made('soon', 'instapay_full');
select is(pg_temp.stop('{"max_owed_egp":100,"owed_grace_days":30}'), '-', 'money on its way to it counts');
select pg_temp.settings('{"max_owed_egp":100,"auto_deduct":false}');
delete from public.marketplace_account_notices;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select public.marketplace_timers_run();
select is(app.marketplace_account_daily(), 0, 'once a day');
select is((select content #>> '{en,body}' from public.notifications where event_type = 'marketplace.account.debt_late' limit 1) like '%EGP 280. Cash payment is off%', true, 'the showroom is warned, and told what stopped');
select is((select count(*)::int from public.notifications where event_type = 'marketplace.account.debt_late' and recipient_user_id = '70000001-0000-4000-8000-000000000001'), 1, 'one warning');
select pg_temp.settings('{"max_owed_egp":2000,"auto_deduct":true}');

-- cash of a returned order the showroom delivered
select pg_temp.made('cash_s', 'cod', 'self', 'delivered', '{"cash_refund_by":"seller","cash_refund_days":3}');
select pg_temp.back('cash_s', 'change_mind');
select is(pg_temp.item('cash_s'), 'buyer -9600', 'it is sending the money back itself: not a debt');
select pg_temp.ago('cash_s', 4);
select is(pg_temp.item('cash_s'), 'owed -9600', 'after its days it is');
select app.marketplace_refund_sent(pg_temp.id('cash_s'), 'refund:cash_s', 9600, true, null, null);
select is(pg_temp.item('cash_s'), 'settled 0', 'the buyer has it');
select pg_temp.made('cash_a', 'cod', 'self', 'delivered', '{"cash_refund_by":"aladdin"}');
select pg_temp.back('cash_a', 'change_mind');
select is(pg_temp.item('cash_a'), 'owed -9600', 'Aladdin pays the buyer: the showroom owes it at once');
select is((select pay_on - app.marketplace_account_today() from app.marketplace_account_items(current_setting('t.a')::uuid) where order_id = pg_temp.id('cash_a')), 3, 'and has three days');
-- refused before delivery
select pg_temp.made('ref', 'instapay_deposit', 'self', 'shipped');
select pg_temp.back('ref', 'refused');
select is(pg_temp.item('ref'), 'waiting 200', 'its trip is paid on the next account day');
select ok(pg_temp.agrees(), 'the account and the ledger agree to the end');

-- H. ACCESS
select pg_temp.seller();
select is((public.marketplace_seller_account(current_setting('t.a')::uuid) ->> 'can_edit')::boolean, true, 'the owner reads and edits');
select is((select count(*)::int from jsonb_array_elements(public.marketplace_seller_account(current_setting('t.a')::uuid) -> 'history')), 7, 'the history, refused receipts too');
select is(pg_temp.err($$ select public.marketplace_seller_account(current_setting('t.b')::uuid) $$), 'mp:not_found', 'not the account of another showroom');
select is(pg_temp.err($$ select public.marketplace_seller_payout_account_save(current_setting('t.b')::uuid, 'mine@instapay', 'Me') $$), 'mp:not_found', 'nor where its money goes');
select is(pg_temp.err($$ select public.marketplace_seller_debt_receipt_request_upload(current_setting('t.b')::uuid, 'image/png') $$), 'mp:not_found', 'nor a receipt for it');
select is(pg_temp.err($$ select public.admin_marketplace_accounts('pay') $$), 'mp:not_permitted', 'nor the admin page');
select is(pg_temp.err($$ select public.admin_marketplace_payout(current_setting('t.a')::uuid, 1, 'IP-1', 'payout-key-x') $$), 'mp:not_permitted', 'and it pays itself nothing');
select pg_temp.as_user('71000005-0000-4000-8000-000000000005');
select is(pg_temp.err(format('select public.marketplace_seller_debt_receipt_confirm(%L, 280)', current_setting('t.proof'))), 'mp:not_found', 'another showroom cannot use its receipt');
select is((select app.marketplace_media_can_read(object_key) from public.marketplace_payment_proofs where id = current_setting('t.proof')::uuid), false, 'or see it');
select pg_temp.admin();
select is(pg_temp.err($$ select public.admin_marketplace_accounts('done') $$), 'mp:not_permitted', 'payouts are the Super Admin''s');
select pg_temp.super();
select is((public.admin_marketplace_accounts('done') ->> 'total')::int, 7, 'who sees every closed transfer');
select is((select a ->> 'organization_id' from jsonb_array_elements(public.admin_marketplace_accounts('owed') -> 'accounts') a), current_setting('t.a'), 'and who owes');
select is((select count(*)::int from unnest(array['anon', 'authenticated', 'service_role']) r(role), unnest(array['marketplace_settlements', 'marketplace_settlement_orders', 'marketplace_account_notices']) t(name),
  unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p(priv) where has_table_privilege(r.role, 'public.' || t.name, p.priv)), 0, 'no client role touches the tables');
select ok(not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) r(role), pg_proc p where p.pronamespace = 'app'::regnamespace
   and (p.proname like 'marketplace_account_%' or p.proname in ('marketplace_showroom_stop', 'marketplace_settlement_json', 'marketplace_assert_account_owner')) and has_function_privilege(r.role, p.oid, 'EXECUTE')), 'nor the inner functions');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('marketplace_seller_account', 'marketplace_seller_payout_account_save',
   'marketplace_seller_debt_receipt_request_upload', 'marketplace_seller_debt_receipt_confirm', 'admin_marketplace_accounts', 'admin_marketplace_payout', 'admin_marketplace_debt_review')
   and (has_function_privilege('anon', p.oid, 'EXECUTE') or not has_function_privilege('authenticated', p.oid, 'EXECUTE'))), 'signed-in people only');
select is((select sum(amount_egp) from public.marketplace_ledger_entries), 0::numeric, 'the ledger sums to zero');

select * from finish();
rollback;
