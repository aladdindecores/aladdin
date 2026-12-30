-- pgTAP: returns and refunds of an order paid to Aladdin (ADR-0046; 20261230150004_marketplace_central_refunds.sql).
-- The numbers are the ones of the approved design: products 9,800, delivery 200, commission 5% (490), return shipping 200.
--
--   A. RETURN     every row of the return table, from the request to the money, with the preview before it.
--   B. EXCEPTION  before the money is sent and not after; never lower; who carries it.
--   C. CASH       cash the showroom collected: sent to Aladdin, or by the showroom itself.
--   D. PART       a part of the order, and the rest later.
--   E. EXCHANGE   only for a defect or damage; only the trip back is paid for.
--   F. REFUSED    prepaid, cash, and a buyer who refuses too often.
--   G. LATE       the reason exists only for a late order.
--   H. OLD FLOW   steps that do not exist here, the courier, and the timers.
--   I. LIST       cancelled, refused and returned orders together, and who may open it.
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
  update public.marketplace_orders set status = p_status, stock_state = case when p_status = 'returned' then 'restocked' else 'deducted' end, delivered_at = case when p_status = 'delivered' then now() end,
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
select pg_temp.settings('{"instapay_address":"aladdin@instapay","instapay_account_name":"Aladdin","max_owed_egp":100000}');

update public.marketplace_stock_locations set supports_pickup = true where organization_id = current_setting('t.a')::uuid;

-- helpers of this file --------------------------------------------------------
create function pg_temp.reason(p_label text) returns uuid language sql as $$
  select id from public.marketplace_seller_message_presets where action = 'return_reason' and label_en = p_label;
$$;
create function pg_temp.units(p_name text, p_qty integer) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('item_id', i.id, 'quantity', p_qty)) from public.marketplace_order_items i where i.order_id = pg_temp.id(p_name);
$$;
create function pg_temp.photo(p_name text) returns uuid[] language plpgsql as $$ -- one confirmed photo waiting for a request
declare v_id uuid := gen_random_uuid(); o public.marketplace_orders := pg_temp.ord(p_name);
begin
  insert into public.marketplace_return_evidence (id, order_id, object_key, mime_type, upload_state, created_by) values (v_id, o.id, 'marketplace/returns/' || o.id || '/' || v_id || '.png', 'image/png', 'confirmed', o.buyer_user_id);
  return array[v_id];
end;
$$;
create function pg_temp.preview(p_name text, p_label text, p_qty integer default 10) returns text language plpgsql as $$ -- refund, delivery taken, return shipping taken
declare q jsonb;
begin
  perform pg_temp.buyer();
  q := public.marketplace_buyer_refund_quote(pg_temp.id(p_name), pg_temp.units(p_name, p_qty), pg_temp.reason(p_label));
  return concat_ws(' ', trim_scale((q ->> 'refund_egp')::numeric), trim_scale((q ->> 'delivery_egp')::numeric), trim_scale((q ->> 'return_shipping_egp')::numeric));
end;
$$;
create function pg_temp.ask(p_name text, p_label text, p_qty integer default 10, p_kind text default 'return') returns void language plpgsql as $$ -- t.r.<name> = return id
begin
  perform pg_temp.buyer();
  perform set_config('t.r.' || p_name, public.marketplace_buyer_return_create(pg_temp.id(p_name), p_kind, pg_temp.units(p_name, p_qty), pg_temp.reason(p_label), null,
    case when p_label in ('I changed my mind', 'It arrived late') then null else pg_temp.photo(p_name) end, null, 'ask-' || gen_random_uuid()) ->> 'id', true);
end;
$$;
create function pg_temp.rid(p_name text) returns uuid language sql as $$ select current_setting('t.r.' || p_name)::uuid $$;
create function pg_temp.returned(p_name text, p_label text, p_qty integer default 10, p_kind text default 'return') returns text language plpgsql as $$ -- asked, approved, back at the showroom
begin
  perform pg_temp.ask(p_name, p_label, p_qty, p_kind);
  perform pg_temp.seller();
  perform public.marketplace_seller_return_decide(pg_temp.rid(p_name), 'approve');
  perform public.marketplace_seller_return_receive(pg_temp.rid(p_name), '[]');
  return (select trim_scale(refund_egp)::text from public.marketplace_buyer_refunds where return_id = pg_temp.rid(p_name));
end;
$$;
create function pg_temp.ref(p_name text) returns uuid language sql as $$ -- the refund of the last return, or of the refused order
  select id from public.marketplace_buyer_refunds where return_id is not distinct from nullif(current_setting('t.r.' || p_name, true), '')::uuid and order_id = pg_temp.id(p_name);
$$;
create function pg_temp.pay_back(p_name text, p_ref text default 'IP-900') returns void language plpgsql as $$
begin perform pg_temp.super(); perform public.admin_marketplace_refund_send(pg_temp.ref(p_name), p_ref); end;
$$;
create function pg_temp.except(p_name text, p_full boolean, p_bearer text) returns void language plpgsql as $$
begin perform pg_temp.super(); perform public.admin_marketplace_refund_exception(pg_temp.ref(p_name), p_full, p_bearer, 'a good customer'); end;
$$;
create function pg_temp.rst(p_name text) returns text language sql as $$
  select concat_ws(' ', r.status, o.payment_status) from public.marketplace_return_requests r join public.marketplace_orders o on o.id = r.order_id where r.id = pg_temp.rid(p_name);
$$;
create function pg_temp.doc(p_name text, p_for text) returns jsonb language sql as $$ select app.marketplace_return_doc(pg_temp.rid(p_name), p_for) $$;
create function pg_temp.notes(p_user text, p_event text) returns integer language sql as $$
  select count(*)::int from public.notifications where recipient_user_id = p_user::uuid and event_type = p_event;
$$;

-- A. EVERY ROW OF THE RETURN TABLE
select pg_temp.made('mind', 'instapay_full'), pg_temp.made('defect', 'instapay_full'), pg_temp.made('damage', 'instapay_full'), pg_temp.made('late', 'instapay_full'),
       pg_temp.made('back_only', 'instapay_full', 'aladdin', 'delivered', '{"change_mind_deduct":"return_only"}'), pg_temp.made('nothing', 'instapay_full', 'aladdin', 'delivered', '{"change_mind_deduct":"none"}');
select pg_temp.settings('{"change_mind_deduct":"both"}');
select set_config('app.marketplace_order_apply', 'on', true);
update public.marketplace_orders set delivery_estimate_latest = current_date - 5, delivery_estimate_earliest = current_date - 6 where id = pg_temp.id('late');
select set_config('app.marketplace_order_apply', 'off', true);
select is(array[pg_temp.preview('mind', 'I changed my mind'), pg_temp.preview('back_only', 'I changed my mind'), pg_temp.preview('nothing', 'I changed my mind'),
    pg_temp.preview('defect', 'The product is defective'), pg_temp.preview('damage', 'Damaged in transit'), pg_temp.preview('late', 'It arrived late')],
  array['9600 200 200', '9800 0 200', '10000 0 0', '10000 0 0', '10000 0 0', '10000 0 0'], 'the buyer sees the exact refund before asking');
select is((select count(*)::int from public.marketplace_return_requests where order_id = pg_temp.id('mind')) + (select sum(quantity_returned)::int from public.marketplace_order_items where order_id = pg_temp.id('mind')), 0, 'the preview saves nothing');
select is(array[pg_temp.returned('mind', 'I changed my mind'), pg_temp.returned('back_only', 'I changed my mind'), pg_temp.returned('nothing', 'I changed my mind'),
    pg_temp.returned('defect', 'The product is defective'), pg_temp.returned('damage', 'Damaged in transit'), pg_temp.returned('late', 'It arrived late')],
  array['9600', '9800', '10000', '10000', '10000', '10000'], 'and that is what is posted when the goods are back');
select is(pg_temp.acc('mind'), '{"platform_cash":10000,"buyer_held":-9600,"delivery_income":-400}'::jsonb, 'change of mind: both trips are paid by the buyer');
select is(pg_temp.acc('back_only'), '{"platform_cash":10000,"buyer_held":-9800,"delivery_income":-400,"shipping_cost":200}'::jsonb, 'only the way back: Aladdin carries 200');
select is(pg_temp.acc('nothing'), '{"platform_cash":10000,"buyer_held":-10000,"delivery_income":-400,"shipping_cost":400}'::jsonb, 'nothing taken: Aladdin carries 400');
select is(pg_temp.acc('defect'), '{"platform_cash":10000,"buyer_held":-10000,"seller_payable":400,"delivery_income":-400}'::jsonb, 'a defect: the showroom carries both trips');
select is(pg_temp.acc('damage'), pg_temp.acc('late'), 'damaged on the way and late: whoever delivered carries them');
select is(pg_temp.acc('late'), '{"platform_cash":10000,"buyer_held":-10000,"delivery_income":-400,"shipping_cost":400}'::jsonb, 'here that is Aladdin');
select is(pg_temp.rst('mind'), 'received refund_due', 'waiting for the transfer');
select is(pg_temp.notes('11111111-1111-4111-8111-111111111111', 'marketplace.order.return_refund_due'), 6, 'the admin who sends money is told each time');
select is((select trim_scale((m ->> 'refund_egp')::numeric) || ' ' || (m ? 'seller_cash_egp')::text || ' ' || (m ? 'seller_shipping_egp')::text from (select pg_temp.doc('defect', 'buyer') -> 'money' m) x), '10000 false false', 'the buyer sees the refund and never who carries the shipping');
select is((pg_temp.doc('defect', 'seller') #>> '{money,seller_shipping_egp}')::numeric, 400::numeric, 'the showroom sees what it carries');
select is((pg_temp.doc('mind', 'buyer') ->> 'max_refund_egp')::numeric, 9600::numeric, 'every page and message says the same amount');

select pg_temp.super();
select is(pg_temp.err(format('select public.admin_marketplace_refund_send(%L, ''  '')', pg_temp.ref('mind'))), 'mp:reference_required', 'no transfer number, no refund');
select pg_temp.pay_back('mind');
select is(pg_temp.rst('mind'), 'refunded refunded', 'sent: the return and the order are closed');
select is(pg_temp.acc('mind'), '{"platform_cash":400,"delivery_income":-400}'::jsonb, 'Aladdin keeps the 400');
select pg_temp.pay_back('mind', 'IP-901');
select is((select count(*)::int from public.marketplace_ledger_transactions where order_id = pg_temp.id('mind') and kind = 'refund'), 1, 'sent twice, counted once');
select is(pg_temp.doc('mind', 'buyer') #>> '{money,sent,0,reference}', 'IP-900', 'the buyer sees the transfer number');
select is(pg_temp.notes('70000009-0000-4000-8000-000000000009', 'marketplace.order.return_refund_paid'), 1, 'and is told once');

-- B. THE EXCEPTION
select is(pg_temp.err($$ select pg_temp.except('mind', true, null) $$), 'mp:refund_already_sent', 'not after the money was sent');
select pg_temp.made('ex', 'instapay_full');
select pg_temp.returned('ex', 'I changed my mind');
select is(pg_temp.err(format('select public.admin_marketplace_refund_exception(%L, true, null, ''x'')', pg_temp.ref('ex'))), 'mp:not_permitted', 'the showroom may not');
select pg_temp.super();
select is(pg_temp.err(format('select public.admin_marketplace_refund_exception(%L, true, null, ''x'')', pg_temp.ref('ex'))), 'mp:reason_required', 'a reason is required');
select pg_temp.except('ex', true, 'seller');
select is(pg_temp.acc('ex'), '{"platform_cash":10000,"buyer_held":-10000,"seller_payable":400,"delivery_income":-400}'::jsonb, 'everything back, and the showroom pays the 400');
select pg_temp.except('ex', true, 'aladdin');
select is(pg_temp.acc('ex'), '{"platform_cash":10000,"buyer_held":-10000,"delivery_income":-400,"shipping_cost":400}'::jsonb, 'changed again: Aladdin pays it');
select is(pg_temp.err($$ select pg_temp.except('ex', false, null) $$), 'mp:refund_not_lower', 'a refund never goes down');
select is((select string_agg(kind, ' ' order by kind, idempotency_key) from (select kind, idempotency_key from public.marketplace_ledger_transactions where order_id = pg_temp.id('ex') and kind in ('return', 'reversal')) x),
  'return return return reversal reversal', 'the ledger keeps every step');
select pg_temp.pay_back('ex');
select is(pg_temp.acc('ex'), '{"platform_cash":0}'::jsonb - 'platform_cash' || '{"delivery_income":-400,"shipping_cost":400}'::jsonb, 'the buyer has all of it');
select pg_temp.except('defect', false, 'aladdin');
select is(pg_temp.acc('defect'), '{"platform_cash":10000,"buyer_held":-10000,"delivery_income":-400,"shipping_cost":400}'::jsonb, 'only another bearer: the refund stays');

-- C. CASH THE SHOWROOM COLLECTED
select pg_temp.made('cash', 'cod', 'self'), pg_temp.made('cash_own', 'cod', 'self', 'delivered', '{"cash_refund_by":"seller"}'), pg_temp.made('dep_own', 'instapay_deposit', 'self');
select pg_temp.returned('cash', 'I changed my mind'), pg_temp.returned('cash_own', 'I changed my mind'), pg_temp.returned('dep_own', 'I changed my mind');
select is((select concat_ws(' ', trim_scale((m ->> 'seller_cash_egp')::numeric), m ->> 'seller_sends', m #>> '{instapay,address}', ((m ->> 'seller_cash_due_at')::timestamptz)::date - current_date) from (select pg_temp.doc('cash', 'seller') -> 'money' m) x),
  '9600 false aladdin@instapay 3', 'the showroom sends the cash to Aladdin within three days');
select is(pg_temp.acc('cash'), '{"seller_payable":9600,"buyer_held":-9600}'::jsonb, 'until then it owes it');
select pg_temp.made('told', 'cod', 'self');
select set_config('t.r.told', pg_temp.a_return('told', 10)::text, true);
select pg_temp.admin();
select app.marketplace_refund_open(pg_temp.id('told'), pg_temp.rid('told'), 'defect', null);
select is(pg_temp.notes('70000001-0000-4000-8000-000000000001', 'marketplace.order.return_cash_due'), 1, 'and is told, unless it pressed the button itself');
select is(app.marketplace_return_actions(pg_temp.rid('cash'), 'seller') && array['record_refund', 'send_cash_refund'], false, 'it records no refund itself');
select pg_temp.pay_back('cash');
select is(pg_temp.rst('cash') || ' ' || pg_temp.acc('cash')::text, 'refunded refunded {"platform_cash": -9600, "seller_payable": 9600}', 'Aladdin does not wait for the cash to pay the buyer');
select is(app.marketplace_return_actions(pg_temp.rid('cash_own'), 'seller') @> array['send_cash_refund'], true, 'the other setting: the showroom sends it to the buyer');
select pg_temp.super();
select is(pg_temp.err(format('select public.admin_marketplace_refund_send(%L, ''IP-1'')', pg_temp.ref('cash_own'))), 'mp:invalid_transition', 'then Aladdin has nothing to send');
select pg_temp.buyer();
select is(pg_temp.err(format('select public.marketplace_seller_cash_refund_sent(%L, ''IP-2'')', pg_temp.rid('cash_own'))), 'mp:not_found', 'only the showroom records it');
select pg_temp.seller();
select is(pg_temp.err(format('select public.marketplace_seller_cash_refund_sent(%L, '''')', pg_temp.rid('cash_own'))), 'mp:reference_required', 'with its transfer number');
select is(public.marketplace_seller_cash_refund_sent(pg_temp.rid('cash_own'), 'IP-2') ->> 'status', 'refunded', 'sent, and closed');
select is(pg_temp.acc('cash_own'), '{}'::jsonb, 'nobody owes anything');
select is((select trim_scale(refund_egp) || ' ' || trim_scale(seller_cash_egp) || ' ' || trim_scale(app.marketplace_refund_aladdin_part(f)) from public.marketplace_buyer_refunds f where id = pg_temp.ref('dep_own')), '9600 6660 2940', 'a deposit: the showroom sends its cash, Aladdin the deposit');
select public.marketplace_seller_cash_refund_sent(pg_temp.rid('dep_own'), 'IP-3');
select is(pg_temp.rst('dep_own'), 'received refund_due', 'one part is not all');
select pg_temp.except('dep_own', true, 'seller');
select is((select trim_scale(refund_egp) || ' ' || trim_scale(seller_cash_egp) || ' ' || trim_scale(app.marketplace_refund_aladdin_part(f)) from public.marketplace_buyer_refunds f where id = pg_temp.ref('dep_own')), '10000 6660 3340', 'the exception after the showroom paid: Aladdin sends the difference');
select pg_temp.pay_back('dep_own');
select is(pg_temp.rst('dep_own') || ' ' || app.marketplace_order_buyer_held(pg_temp.id('dep_own'))::int, 'refunded refunded 0', 'both parts sent');
select pg_temp.settings('{"cash_refund_by":"aladdin"}');

-- D. A PART
select pg_temp.made('part', 'instapay_full');
select is(pg_temp.preview('part', 'I changed my mind', 3), '2740 0 200', 'three of ten: only the way back is taken');
select is(pg_temp.err($$ select pg_temp.preview('part', 'I changed my mind', 11) $$), 'mp:quantity_exceeds_order', 'not more than was bought');
select is(pg_temp.returned('part', 'I changed my mind', 3), '2740', 'the same amount');
select pg_temp.pay_back('part');
select is(pg_temp.rst('part'), 'refunded collected', 'the rest of the order stays paid');
select is(pg_temp.returned('part', 'The product is defective', 7), '6860', 'the rest came back later');
select pg_temp.pay_back('part');
select is(pg_temp.rst('part') || ' ' || app.marketplace_order_seller_net(pg_temp.id('part'))::int, 'refunded refunded -200', 'all of it back: the showroom only pays the trip of its defect');

-- E. EXCHANGE
select pg_temp.made('xc', 'instapay_full'), pg_temp.made('xdmg', 'instapay_full'), pg_temp.made('xself', 'cod', 'self', 'delivered', '{"damage_bearer":"aladdin"}');
select pg_temp.settings('{"damage_bearer":"carrier"}');
select is(pg_temp.err($$ select pg_temp.ask('xc', 'I changed my mind', 10, 'exchange') $$), 'mp:return_not_eligible', 'no exchange for a change of mind');
select pg_temp.returned('xc', 'I received a different product', 10, 'exchange'), pg_temp.returned('xdmg', 'Damaged in transit', 10, 'exchange'), pg_temp.returned('xself', 'Damaged in transit', 10, 'exchange');
select is(pg_temp.ledger('xc') like '%exchange_shipping seller_payable 200, exchange_shipping delivery_income -200%', true, 'the wrong product: the showroom pays the trip back');
select is(pg_temp.ledger('xdmg') like '%exchange_shipping shipping_cost 200, exchange_shipping delivery_income -200%', true, 'damaged on the way: Aladdin does');
select is(pg_temp.ledger('xself') like '%exchange_shipping shipping_cost 200, exchange_shipping seller_payable -200%', true, 'the showroom made the trip and Aladdin pays it');
select is((select count(*)::int from public.marketplace_buyer_refunds where return_id = pg_temp.rid('xc')) + app.marketplace_order_buyer_held(pg_temp.id('xc'))::int, 0, 'no money goes back');
select pg_temp.seller();
select is(public.marketplace_seller_exchange_fulfil(pg_temp.rid('xc')) ->> 'status', 'exchanged', 'the replacement is handed over as before');

-- F. REFUSED
select pg_temp.made('no_full', 'instapay_full', 'aladdin', 'returned'), pg_temp.made('no_dep', 'instapay_deposit', 'aladdin', 'returned'), pg_temp.made('no_ship', 'instapay_full', 'aladdin', 'shipped');
select app.marketplace_order_refused(pg_temp.id('no_full'), null), app.marketplace_order_refused(pg_temp.id('no_dep'), null);
select app.marketplace_order_refused(pg_temp.id('no_full'), null);
select is(array(select trim_scale(f.refund_egp) || ' ' || o.payment_status from public.marketplace_buyer_refunds f join public.marketplace_orders o on o.id = f.order_id where f.return_id is null order by f.refund_egp desc),
  array['9800 refund_due', '2740 refund_due'], 'what was paid, less the delivery');
select is(pg_temp.err(format('select app.marketplace_order_refused(%L, null)', pg_temp.id('no_ship'))), 'mp:invalid_transition', 'only when the goods are back');
select pg_temp.except('no_dep', true, 'aladdin');
select is(pg_temp.acc('no_dep'), '{"platform_cash":2940,"buyer_held":-2940,"delivery_income":-200,"shipping_cost":200}'::jsonb, 'the exception works here too');
select pg_temp.pay_back('no_full');
select is(pg_temp.st('no_full') || ' ' || pg_temp.acc('no_full')::text, 'returned refunded restocked {"platform_cash": 200, "delivery_income": -200}', 'sent');
select is(app.marketplace_buyer_cash_stopped('70000009-0000-4000-8000-000000000009'), false, 'orders paid beforehand do not stop cash');
select pg_temp.made('no_cash', 'cod', 'aladdin', 'returned');
select app.marketplace_order_refused(pg_temp.id('no_cash'), null);
select is(pg_temp.st('no_cash') || ' ' || pg_temp.acc('no_cash')::text, 'returned not_collected restocked {"shipping_cost": 200, "delivery_income": -200}', 'nothing was paid: nothing goes back, and the trip is ours');
select is(app.marketplace_buyer_cash_stopped('70000009-0000-4000-8000-000000000009'), false, 'one refused cash order of two');
select pg_temp.made('no_cash2', 'cod', 'aladdin', 'returned');
select is(app.marketplace_buyer_cash_stopped('70000009-0000-4000-8000-000000000009'), true, 'two: cash stops');
select pg_temp.buyer();
select is(pg_temp.prep('instapay_full') #> '{quote,payment,methods_enabled,cod}', 'false'::jsonb, 'and checkout does not offer it');
select pg_temp.settings('{"refused_cash_limit":0}');
select is(app.marketplace_buyer_cash_stopped('70000009-0000-4000-8000-000000000009'), false, '0 means never');

-- G. THE LATE REASON
select pg_temp.made('ontime', 'instapay_full');
select pg_temp.buyer();
select is(public.marketplace_buyer_return_eligibility(pg_temp.id('ontime')) -> 'reasons' @> '[{"label_en":"It arrived late"}]', false, 'not offered when it came in time');
select is(pg_temp.err($$ select pg_temp.ask('ontime', 'It arrived late') $$), 'mp:preset_invalid', 'and refused');
select set_config('app.marketplace_order_apply', 'on', true);
update public.marketplace_orders set delivery_estimate_latest = current_date - 5, delivery_estimate_earliest = current_date - 6 where id = pg_temp.id('ontime');
select set_config('app.marketplace_order_apply', 'off', true);
select is(public.marketplace_buyer_return_eligibility(pg_temp.id('ontime')) -> 'reasons' @> '[{"label_en":"It arrived late","money_reason":"late"},{"money_reason":"change_mind"},{"money_reason":"defect"},{"money_reason":"damage"}]', true, 'offered after its date');
select pg_temp.made('old', 'instapay_full');
select set_config('app.marketplace_order_apply', 'on', true);
update public.marketplace_orders set delivered_at = now() - interval '20 days' where id = pg_temp.id('old');
select set_config('app.marketplace_order_apply', 'off', true);
select is(pg_temp.err($$ select pg_temp.ask('old', 'I changed my mind') $$), 'mp:return_window_closed', 'no change of mind after 14 days');
select is(pg_temp.returned('old', 'The product is defective'), '10000', 'a defect is still refunded in full');

-- H. STEPS
select pg_temp.made('walk', 'instapay_full');
select pg_temp.ask('walk', 'I changed my mind');
select is(app.marketplace_return_actions(pg_temp.rid('walk'), 'seller'), array['approve', 'reject'], 'no partial offers');
select pg_temp.seller();
select is(pg_temp.err(format('select public.marketplace_seller_return_decide(%L, ''propose_partial'', null, null, null, 100)', pg_temp.rid('walk'))), 'mp:invalid_payload', 'not by a direct call either');
select public.marketplace_seller_return_decide(pg_temp.rid('walk'), 'approve');
select is(app.marketplace_return_actions(pg_temp.rid('walk'), 'buyer') @> array['mark_shipped'], false, 'the buyer ships nothing');
select pg_temp.buyer();
select is(pg_temp.err(format('select public.marketplace_buyer_return_mark_shipped(%L, null)', pg_temp.rid('walk'))), 'mp:invalid_transition', 'whoever delivered it collects it');
select app.marketplace_return_courier_step(pg_temp.rid('walk'), 'picked_up', null);
select app.marketplace_return_courier_step(pg_temp.rid('walk'), 'picked_up', null);
select is((select status from public.marketplace_return_requests where id = pg_temp.rid('walk')) || ' ' || pg_temp.notes('70000001-0000-4000-8000-000000000001', 'marketplace.order.return_collected'), 'in_transit 1', 'the courier has it, and the showroom is told once');
select app.marketplace_return_courier_step(pg_temp.rid('walk'), 'done', null);
select is(pg_temp.ref('walk'), null, 'the refund waits until the showroom confirms the goods');
select pg_temp.seller();
select public.marketplace_seller_return_receive(pg_temp.rid('walk'), '[]');
select is(pg_temp.err(format('select public.marketplace_seller_refund_record(%L, 9600)', pg_temp.rid('walk'))), 'mp:invalid_transition', 'the showroom records no refund');
select set_config('t.before', pg_temp.notes('11111111-1111-4111-8111-111111111111', 'marketplace.order.return_refund_due')::text, true);
select app.marketplace_return_timer_tick(t, now() + interval '8 days') from public.marketplace_timers t where subject_id = pg_temp.rid('walk') and kind = 'return_refund_due';
select is((select in_admin_queue from public.marketplace_return_requests where id = pg_temp.rid('walk'))::text || ' ' || (pg_temp.notes('11111111-1111-4111-8111-111111111111', 'marketplace.order.return_refund_due') - current_setting('t.before')::int)
  || ' ' || pg_temp.notes('70000001-0000-4000-8000-000000000001', 'marketplace.return.seller_reminder'), 'false 1 0', 'after seven days the admin is reminded, not the showroom');

-- I. THE LIST
select pg_temp.place('gone', 'instapay_full');
select pg_temp.review('gone', true);
select pg_temp.buyer();
select public.marketplace_buyer_order_cancel_v2(pg_temp.id('gone'), null, 'changed plans');
select pg_temp.admin();
select is(pg_temp.err($$ select public.admin_marketplace_refunds() $$), 'mp:not_permitted', 'an administrator without the money permission');
select pg_temp.super();
select is((select string_agg(distinct i ->> 'reason', ' ' order by i ->> 'reason') from jsonb_array_elements(public.admin_marketplace_refunds('due', 100) -> 'items') i), 'cancelled change_mind damage defect late refused', 'cancelled, refused and returned orders in one list');
select is((select concat_ws(' ', trim_scale((i ->> 'paid_egp')::numeric), trim_scale((i ->> 'deducted_egp')::numeric), trim_scale((i ->> 'send_egp')::numeric), trim_scale((i #>> '{exception,all,refund_egp}')::numeric), trim_scale((i #>> '{exception,all,borne_egp}')::numeric))
  from jsonb_array_elements(public.admin_marketplace_refunds('due', 100) -> 'items') i where i ->> 'return_id' = pg_temp.rid('walk')::text), '10000 400 9600 10000 400', 'what to send, and what the exception would cost');
select is((public.admin_marketplace_refunds('done', 100) ->> 'total')::int, (select count(*)::int from public.marketplace_buyer_refunds where closed_at is not null), 'the closed ones');
select is(has_table_privilege('authenticated', 'public.marketplace_buyer_refunds', 'SELECT') or has_table_privilege('service_role', 'public.marketplace_buyer_refunds', 'SELECT'), false, 'no client role reads the table');
select ok(not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) r(role), pg_proc p where p.pronamespace = 'app'::regnamespace
   and p.proname like 'marketplace_refund_%' and has_function_privilege(r.role, p.oid, 'EXECUTE')), 'nor posts a refund');
select is((select sum(amount_egp) from public.marketplace_ledger_entries), 0::numeric, 'the ledger sums to zero');

select * from finish();
rollback;
