-- pgTAP: one full trial of an order paid to Aladdin (ADR-0046): every case of the approved design, by the real steps of the buyer, the showroom, the courier and the admin.
-- The numbers are the ones of the design: products 9,800, delivery 200, commission 5% (490), return shipping 200.
--
--   A. SEVEN DELIVERIES   by who delivers and how it was paid; the cash reaches Aladdin.
--   B. PAYDAY             one transfer for the seven, less what the showroom owes.
--   C. REFUSED, CANCELLED  the trip is paid by the one the settings name; the rest goes back.
--   D. RETURNS            before the payday and after it; the showroom transfers what is left to pay.
--   Z. THE END            nobody holds or owes anything, and Aladdin keeps exactly its income.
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
  insert into public.marketplace_return_requests (id, order_id, buyer_user_id, seller_organization_id, kind, claim_type, reason_label_ar, reason_label_en, remedy, return_shipping_payer, idempotency_key, seller_due_at, status)
  values (v_id, o.id, o.buyer_user_id, o.seller_organization_id, 'return', 'general', 'سبب', 'Reason', 'refund', 'buyer', 'return-' || v_id, now() + interval '3 days', p_status);
  insert into public.marketplace_return_items (return_id, order_item_id, quantity) select v_id, i.id, p_qty from public.marketplace_order_items i where i.order_id = o.id;
  return v_id;
end;
$$;

update public.marketplace_platform_settings set central_payment_enabled = true;
select pg_temp.settings('{"instapay_address":"aladdin@instapay","instapay_account_name":"Aladdin"}');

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

create function pg_temp.sums() returns jsonb language sql as $$ -- the whole ledger, by account, zeros left out
  select coalesce(jsonb_object_agg(a, s), '{}') from (select account a, trim_scale(sum(amount_egp)) s from public.marketplace_ledger_entries group by 1 having sum(amount_egp) <> 0) x;
$$;
create function pg_temp.deliver(p_name text, p_method text, p_mode text default 'aladdin') returns text language plpgsql as $$
begin
  perform pg_temp.ready(p_name, p_method, p_mode);
  if p_mode = 'aladdin' then
    perform pg_temp.assign(p_name); perform pg_temp.step(p_name, 'picked_up'); perform pg_temp.step(p_name, 'delivered', pg_temp.code(p_name));
  else
    if p_mode = 'seller' then perform pg_temp.act(p_name, 'mark_shipped'); end if;
    perform pg_temp.act(p_name, 'mark_delivered', jsonb_build_object('code', pg_temp.code(p_name)));
  end if;
  return (pg_temp.ord(p_name)).status;
end;
$$;
create function pg_temp.hand_cash() returns void language plpgsql as $$ -- the courier says it, the admin counts it
begin
  perform pg_temp.courier(); perform public.marketplace_courier_cash_handed();
  perform pg_temp.admin(); perform public.admin_marketplace_cash_review((select id from public.marketplace_cash_handovers where state = 'said'), true);
end;
$$;
create function pg_temp.account() returns jsonb language sql as $$ select app.marketplace_account_sums(current_setting('t.a')::uuid) $$;
create function pg_temp.n(p jsonb, p_key text) returns text language sql as $$ select trim_scale((p ->> p_key)::numeric)::text $$;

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
create function pg_temp.back(p_name text, p_label text, p_qty integer default 10, p_mode text default 'aladdin') returns text language plpgsql as $$ -- asked, approved, brought back, checked; answers the refund
begin
  perform pg_temp.ask(p_name, p_label, p_qty);
  perform pg_temp.seller(); perform public.marketplace_seller_return_decide(pg_temp.rid(p_name), 'approve');
  if p_mode = 'aladdin' then
    perform pg_temp.admin(); perform public.admin_marketplace_trip_assign(pg_temp.id(p_name), pg_temp.rid(p_name), '44444444-4444-4444-8444-444444444444');
    perform pg_temp.courier();
    perform public.marketplace_courier_step(j.id, x.step) from public.marketplace_courier_jobs j, unnest(array['picked_up', 'brought_back']) with ordinality x(step, n) where j.return_id = pg_temp.rid(p_name) order by x.n;
  end if;
  perform pg_temp.seller(); perform public.marketplace_seller_return_receive(pg_temp.rid(p_name), '[]');
  return (select trim_scale(refund_egp)::text from public.marketplace_buyer_refunds where return_id = pg_temp.rid(p_name));
end;
$$;
create function pg_temp.pay_debt(p_amount numeric) returns text language plpgsql as $$ -- the showroom uploads its receipt, the admin confirms it
declare v_id uuid; v_key text; v_claims text;
begin
  perform pg_temp.seller();
  v_id := (public.marketplace_seller_debt_receipt_request_upload(current_setting('t.a')::uuid, 'image/png') ->> 'proof_id')::uuid;
  select object_key into v_key from public.marketplace_payment_proofs where id = v_id;
  v_claims := current_setting('request.jwt.claims');
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform public.media_storage_reserve('marketplace', v_key, 'r2', '70000001-0000-4000-8000-000000000001');
  perform public.media_storage_attest('marketplace', v_key, '70000001-0000-4000-8000-000000000001', 'r2', 900, 'image/png', repeat('e', 64));
  perform set_config('request.jwt.claims', v_claims, true);
  perform public.marketplace_seller_debt_receipt_confirm(v_id, p_amount);
  perform pg_temp.super();
  return public.admin_marketplace_debt_review((select id from public.marketplace_settlements where proof_id = v_id), true) ->> 'state';
end;
$$;

-- A. SEVEN DELIVERIES
select is(array[pg_temp.deliver('a_cod', 'cod'), pg_temp.deliver('a_full', 'instapay_full'), pg_temp.deliver('a_dep', 'instapay_deposit'), pg_temp.deliver('s_full', 'instapay_full', 'seller'),
    pg_temp.deliver('s_dep', 'instapay_deposit', 'seller'), pg_temp.deliver('s_cod', 'cod', 'seller'), pg_temp.deliver('pick', 'instapay_full', 'pickup')],
  array_fill('delivered'::text, array[7]), 'seven orders, delivered by their real steps');
select is(pg_temp.sums(), '{"platform_cash":35680,"courier_cash":17060,"seller_payable":-48710,"commission_income":-3430,"delivery_income":-600}'::jsonb, 'who holds what');
select pg_temp.hand_cash();
select is(pg_temp.sums(), '{"platform_cash":52740,"seller_payable":-48710,"commission_income":-3430,"delivery_income":-600}'::jsonb, 'the courier carries nothing');

-- B. PAYDAY
select is(pg_temp.n(pg_temp.account(), 'payout_egp') || ' ' || pg_temp.n(pg_temp.account(), 'waiting_egp'), '0 49200', 'nothing is due on the day of the delivery');
create or replace function app.marketplace_account_today() returns date language sql stable set search_path = '' as $$ select (now() at time zone 'Africa/Cairo')::date + 45 $$;
select is(pg_temp.n(pg_temp.account(), 'payout_egp') || ' ' || pg_temp.n(pg_temp.account(), 'deducted_egp'), '48710 490', 'after its payday: one transfer, less the commission of the cash order');
select pg_temp.super();
select is(public.admin_marketplace_payout(current_setting('t.a')::uuid, 48710, 'IP-PAY-1', 'trial-payout-1') ->> 'state', 'confirmed', 'the admin transfers it');
select is(pg_temp.n(pg_temp.account(), 'payout_egp') || ' ' || pg_temp.n(pg_temp.account(), 'owed_egp'), '0 0', 'and the account is even');

select is(pg_temp.sums(), '{"platform_cash":4030,"commission_income":-3430,"delivery_income":-600}'::jsonb, 'Aladdin holds exactly what it earned');

-- C. REFUSED AND CANCELLED
select pg_temp.ready('no_full', 'instapay_full'), pg_temp.ready('no_cash', 'cod'), pg_temp.ready('gone', 'instapay_full');
select pg_temp.assign(n), pg_temp.step(n, 'picked_up'), pg_temp.step(n, 'refused'), pg_temp.step(n, 'brought_back') from unnest(array['no_full', 'no_cash']) n;
select pg_temp.act('gone', 'cancel', '{"message":"The product is damaged"}');
select is(pg_temp.st('no_full') || ', ' || pg_temp.st('no_cash') || ', ' || pg_temp.st('gone'), 'returned refund_due restocked, returned not_collected restocked, cancelled refund_due restocked', 'what each waits for');
select pg_temp.pay_back('no_full');
select is(public.admin_marketplace_order_refund(pg_temp.id('gone'), true, 'IP-77') ->> 'replayed', 'false', 'the cancelled order is paid back');
select is(pg_temp.acc('no_full')::text || pg_temp.acc('no_cash')::text || pg_temp.acc('gone')::text, '{"platform_cash": 200, "delivery_income": -200}{"shipping_cost": 200, "delivery_income": -200}{}', 'the refused prepaid order pays its trip, the cash one is our cost, the cancelled one costs nobody');

-- D. RETURNS, before the payday and after it
select pg_temp.deliver('r_mind', 'instapay_full'), pg_temp.deliver('r_defect', 'instapay_full'), pg_temp.deliver('r_damage', 'instapay_full'), pg_temp.deliver('r_part', 'cod', 'seller'), pg_temp.deliver('good', 'cod');
select pg_temp.hand_cash();
select is(array[pg_temp.back('r_mind', 'I changed my mind'), pg_temp.back('r_defect', 'The product is defective'), pg_temp.back('r_damage', 'Damaged in transit'),
    pg_temp.back('r_part', 'I changed my mind', 3, 'seller'), pg_temp.back('a_full', 'The product is defective')],
  array['9600', '10000', '10000', '2740', '10000'], 'the refund of each return, one of them after the showroom was paid');
select pg_temp.pay_back(n, 'IP-R-' || n) from unnest(array['r_mind', 'r_defect', 'r_damage', 'r_part', 'a_full']) n;
select is((select coalesce(sum(app.marketplace_order_buyer_held(o.id)), 0) from public.marketplace_orders o where o.payment_terms_version is not null), 0::numeric, 'every buyer has their money back');
select is(array(select pg_temp.acc(n) ->> 'seller_payable' from unnest(array['r_mind', 'r_defect', 'r_damage', 'r_part', 'a_full', 'good']) with ordinality x(n, i) order by i),
  array[null, '400', null, '3083', '400', '-9310'], 'what each leaves with the showroom');
select is(pg_temp.n(pg_temp.account(), 'ready_egp') || ' ' || pg_temp.n(pg_temp.account(), 'owed_egp') || ' ' || pg_temp.n(pg_temp.account(), 'debt_egp'), '9310 13193 3883',
  'the order it was paid for came back: the new sale covers a part, the showroom transfers the rest');
select is(pg_temp.pay_debt(3883), 'confirmed', 'it transfers it');
select is(pg_temp.n(pg_temp.account(), 'ready_egp') || ' ' || pg_temp.n(pg_temp.account(), 'owed_egp'), '0 0', 'the account is even again');

-- Z. THE END
select is(pg_temp.sums(), '{"platform_cash":5773,"commission_income":-3773,"delivery_income":-2600,"shipping_cost":600}'::jsonb, 'Aladdin holds what it earned less its own trips, and nobody owes anything');

select * from finish();
rollback;
