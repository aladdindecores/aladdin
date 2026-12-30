-- pgTAP: card payments, database part (20261230090001_marketplace_card_payments.sql).
--
--   A. OFF      card is offered only with both switches on.
--   B. PLACE    the order waits without a receipt; nobody is told; 30 minutes; three unpaid at most.
--   C. ATTEMPT  the buyer's only; the amount of the order; one unfinished at a time.
--   D. APPLY    paid confirms once; wrong amount and a second payment go to review; paid after cancel is owed back.
--   E. TIMEOUT  cancelled and released.
--   F. ACCESS   what client roles may call.
--
-- Fixtures (seed): showroom 9c000000-...001 (owner 70000001), buyer 70000009, 55555555 (Administrator), 11111111 (made Super Admin HERE).
create extension if not exists pgtap;

begin;
select no_plan();

update auth.users set email_confirmed_at = now()
  where id in ('70000001-0000-4000-8000-000000000001', '70000009-0000-4000-8000-000000000009',
    '11111111-1111-4111-8111-111111111111', '55555555-5555-4555-8555-555555555555');
select set_config('t.a', '9c000000-cccc-4ccc-8ccc-000000000001', true);
select set_config('app.marketplace_seller_write', 'on', true);
insert into public.marketplace_seller_accounts (organization_id, status, approved_at)
values (current_setting('t.a')::uuid, 'approved', now())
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
  perform set_config('t.slug', (select slug from public.marketplace_products where id = v_id), true);
  perform set_config('t.id', v_id::text, true);
end;
$$;

select pg_temp.as_user('70000001-0000-4000-8000-000000000001');
select pg_temp.product(current_setting('t.a'), 'wall_panel', 'CARDPANEL', 980);
select public.marketplace_seller_delivery_areas_save(current_setting('t.a')::uuid, '[{"governorate_key":"cairo"}]');
select public.marketplace_seller_delivery_terms_save(current_setting('t.a')::uuid, '{"preparation_days":2}',
  '[{"governorate_key":"cairo","fee_egp":75,"duration_min_days":1,"duration_max_days":3,"next_day_available":true,"next_day_fee_egp":40}]');
select public.marketplace_seller_payment_settings_save(current_setting('t.a')::uuid, '{"cod_enabled":true,"instapay_enabled":true,"instapay_deposit_percent":50,"instapay_full_enabled":true,"instapay_address":"shop@instapay","instapay_account_name":"The Shop"}');
set local session_replication_role = replica;
update public.marketplace_products set status = 'published', published_at = now() where id = current_setting('t.id')::uuid;
set local session_replication_role = origin;

update public.profiles set phone_e164 = '+201999000009', phone_country_iso2 = 'EG', phone_national = '01999000009', phone_verified_at = now()
 where user_id = '70000009-0000-4000-8000-000000000009';
delete from public.marketplace_buyer_addresses where user_id = '70000009-0000-4000-8000-000000000009';
select pg_temp.as_user('70000009-0000-4000-8000-000000000009');
select public.marketplace_buyer_address_save(jsonb_build_object('id', 'a0000000-0000-4000-8000-0000000000c3', 'kind', 'home', 'governorate_key', 'cairo', 'area_key', 'new-cairo',
  'street', '12 Example Street', 'building', '4', 'floor', '3', 'apartment', '7', 'landmark', 'next to the pharmacy', 'recipient_first_name', 'Test',
  'recipient_last_name', 'Buyer', 'recipient_phone_e164', '+201999000009'));

insert into public.admin_role_assignments (user_id, role_id, scope_type, assigned_by)
select '11111111-1111-4111-8111-111111111111', r.id, 'platform', '55555555-5555-4555-8555-555555555555' from public.admin_roles r where r.key = 'super_admin';

create function pg_temp.buyer() returns void language sql as $$ select pg_temp.as_user('70000009-0000-4000-8000-000000000009') $$;
create function pg_temp.super() returns void language sql as $$ select pg_temp.as_user('11111111-1111-4111-8111-111111111111') $$;
create function pg_temp.prep(p_method text) returns jsonb language sql as $$
  select public.marketplace_checkout_prepare(jsonb_build_array(jsonb_build_object('slug', current_setting('t.slug'), 'sku', 'CARDPANEL', 'qty', 1)),
    'delivery', 'a0000000-0000-4000-8000-0000000000c3'::uuid, 'standard', p_method, null);
$$;
create function pg_temp.place(p_name text) returns void language plpgsql as $$ -- t.o.<name> = order id
declare v_q jsonb; v_s uuid;
begin
  perform pg_temp.buyer();
  v_q := pg_temp.prep('card'); v_s := (v_q ->> 'session_id')::uuid;
  perform public.marketplace_checkout_confirm(v_s, v_q ->> 'quote_hash', 'card-key-' || p_name, null);
  perform set_config('t.o.' || p_name, (select o.id::text from public.marketplace_orders o join public.marketplace_checkout_sessions c on c.confirmed_checkout_id = o.checkout_id where c.id = v_s), true);
end;
$$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('t.o.' || p_name)::uuid $$;
create function pg_temp.st(p_name text) returns text language sql as $$
  select concat_ws(' ', status, payment_status, stock_state) from public.marketplace_orders where id = pg_temp.id(p_name);
$$;
create function pg_temp.start(p_name text) returns jsonb language plpgsql as $$
begin
  perform pg_temp.buyer();
  return public.marketplace_card_attempt_start(pg_temp.id(p_name));
end;
$$;
create function pg_temp.pay(p_attempt jsonb, p_txn text, p_status text default 'paid', p_amount numeric default null) returns text language sql as $$
  select public.marketplace_card_payment_apply((p_attempt ->> 'attempt_id')::uuid, p_txn, p_status,
    coalesce(p_amount, (p_attempt ->> 'amount_egp')::numeric), 'EGP', 'webhook') ->> 'outcome';
$$;
create function pg_temp.told(p_name text, p_user text) returns text language sql as $$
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

-- A. OFF
select is((select card_payment_enabled from public.marketplace_platform_settings limit 1), false, 'card starts switched off');
select pg_temp.buyer();
select ok(not (pg_temp.prep('cod') #> '{quote,payment,methods_enabled}') ? 'card', 'off: the quote has no new key');
select ok(pg_temp.prep('card') ->> 'ready' <> 'true', 'off: card is refused');
update public.marketplace_platform_settings set card_payment_enabled = true;
select ok(pg_temp.prep('card') ->> 'ready' <> 'true', 'the card switch alone is not enough');
update public.marketplace_platform_settings set central_payment_enabled = true;
select set_config('t.q', pg_temp.prep('card')::text, true);
select is(current_setting('t.q')::jsonb ->> 'ready', 'true', 'both on: ready without a receipt');
select is(current_setting('t.q')::jsonb #>> '{quote,payment,pay_now_egp}', current_setting('t.q')::jsonb #>> '{quote,total_egp}', 'card pays the whole total');

-- B. PLACE
select pg_temp.place('a');
select is(pg_temp.st('a'), 'awaiting_payment awaiting_card pending', 'the order waits and holds its stock');
select is(pg_temp.timers('a'), 'order_card_payment', 'with the payment clock only');
select is(pg_temp.told('a', '70000001-0000-4000-8000-000000000001'), '-', 'the showroom is told nothing');
select is(pg_temp.told('a', '55555555-5555-4555-8555-555555555555'), '-', 'no admin either');
select pg_temp.super();
select is(public.admin_marketplace_receipts('waiting') -> 'total', '0'::jsonb, 'and it is nobody''s waiting receipt');
select pg_temp.place('b'), pg_temp.place('c');
select is(pg_temp.err($$ select pg_temp.place('d') $$), 'mp:too_many_unpaid_orders', 'a fourth unpaid order is refused');

-- C. ATTEMPT
select set_config('t.x', pg_temp.start('a')::text, true);
select is((current_setting('t.x')::jsonb ->> 'amount_egp')::numeric, (select paid_now_egp from public.marketplace_orders where id = pg_temp.id('a')), 'the order''s amount');
select is(pg_temp.start('a') ->> 'attempt_id', current_setting('t.x')::jsonb ->> 'attempt_id', 'asking again returns the same attempt');
select pg_temp.super();
select is(pg_temp.err(format('select public.marketplace_card_attempt_start(%L)', pg_temp.id('a'))), 'mp:not_found', 'somebody else''s order');
select public.marketplace_card_attempt_session((current_setting('t.x')::jsonb ->> 'attempt_id')::uuid, 'sess-1', 'https://payments.example/s/1');
select is(pg_temp.start('a') ->> 'session_url', 'https://payments.example/s/1', 'the page to send the buyer to');

-- D. APPLY
select is(pg_temp.pay(current_setting('t.x')::jsonb, 'tx-0', 'failed'), 'failed', 'a declined card');
select is(pg_temp.st('a'), 'awaiting_payment awaiting_card pending', 'changes nothing');
select is(pg_temp.pay(current_setting('t.x')::jsonb, 'tx-1'), 'confirmed', 'paid');
select is(pg_temp.st('a'), 'new collected pending', 'the showroom gets the order');
select is(pg_temp.timers('a'), 'order_seller_start', 'its clock starts');
select matches(pg_temp.ledger('a'), '^collect platform_cash (\d+), collect buyer_held -\1$', 'one ledger entry');
select is(pg_temp.told('a', '70000001-0000-4000-8000-000000000001'), 'placed', 'now it is told');
select is(pg_temp.pay(current_setting('t.x')::jsonb, 'tx-1'), 'duplicate', 'the same report twice');
select is(pg_temp.pay(current_setting('t.x')::jsonb, 'tx-2'), 'second_payment', 'another payment of a paid order');
select is((select state from public.marketplace_payment_attempts where id = (current_setting('t.x')::jsonb ->> 'attempt_id')::uuid), 'review', 'is kept for a person');
select is(pg_temp.told('a', '11111111-1111-4111-8111-111111111111'), 'card_review', 'who is told');
select matches(pg_temp.ledger('a'), '^collect platform_cash (\d+), collect buyer_held -\1$', 'and posted once only');

select set_config('t.y', pg_temp.start('b')::text, true);
select is(pg_temp.pay(current_setting('t.y')::jsonb, 'tx-3', 'paid', 1), 'mismatch', 'another amount');
select is(pg_temp.st('b'), 'awaiting_payment awaiting_card pending', 'confirms nothing');
select is(pg_temp.err(format('select pg_temp.start(%L)', 'b')), 'mp:payment_under_review', 'and no second charge while a person looks');

select set_config('t.z', pg_temp.start('c')::text, true);
select public.marketplace_buyer_order_cancel_v2(pg_temp.id('c'), null, 'I changed my mind');
select is(pg_temp.st('c'), 'cancelled not_collected released', 'an unpaid order is cancelled, nothing owed');
select public.marketplace_card_attempt_session((current_setting('t.z')::jsonb ->> 'attempt_id')::uuid, 'sess-c', 'https://payments.example/s/c');
select ok(public.marketplace_card_attempts_due() @> jsonb_build_array(jsonb_build_object('session_id', 'sess-c')), 'the job still asks about a cancelled order');
select is(pg_temp.pay(current_setting('t.z')::jsonb, 'tx-4'), 'paid_after_cancel', 'the money arrives afterwards');
select is(pg_temp.st('c'), 'cancelled refund_due released', 'it is owed back');
select is(pg_temp.told('c', '70000001-0000-4000-8000-000000000001'), '-', 'the showroom never heard of it');
select pg_temp.super();
select is(pg_temp.err(format('select public.admin_marketplace_order_refund(%L, false)', pg_temp.id('c'))), 'mp:invalid_transition', 'it cannot be "not found"');
select public.admin_marketplace_order_refund(pg_temp.id('c'), true, 'KS-1');
select is((select count(*)::int || ' ' || trim_scale(sum(e.amount_egp) filter (where e.account = 'buyer_held')) from public.marketplace_ledger_entries e
             join public.marketplace_ledger_transactions t on t.id = e.transaction_id where t.order_id = pg_temp.id('c')), '4 0', 'in and out are written, once each');

-- E. TIMEOUT
select pg_temp.place('t');
select set_config('request.jwt.claims', '{"role":"service_role"}', true); -- the runner is nobody: an actor is never notified of their own act
select public.marketplace_timers_run(200, now() + interval '29 minutes');
select is(pg_temp.st('t'), 'awaiting_payment awaiting_card pending', '29 minutes: waiting');
select public.marketplace_timers_run(200, now() + interval '31 minutes');
select is(pg_temp.st('t'), 'cancelled not_collected released', '31 minutes: cancelled and the stock is free');
select is(pg_temp.told('t', '70000009-0000-4000-8000-000000000009') like '%cancelled_timeout_card', true, 'the buyer is told');
select is(pg_temp.told('t', '70000001-0000-4000-8000-000000000001'), '-', 'the showroom is not');
select is(pg_temp.err(format('select pg_temp.start(%L)', 't')), 'mp:invalid_transition', 'no payment for a cancelled order');

-- F. ACCESS
select ok(not has_function_privilege('authenticated', 'public.marketplace_card_payment_apply(uuid,text,text,numeric,text,text)', 'EXECUTE')
      and not has_function_privilege('anon', 'public.marketplace_card_payment_apply(uuid,text,text,numeric,text,text)', 'EXECUTE'), 'no client reports a payment');
select ok(not has_function_privilege('authenticated', 'public.marketplace_card_attempt_session(uuid,text,text)', 'EXECUTE')
      and not has_function_privilege('authenticated', 'public.marketplace_card_attempt_get(uuid)', 'EXECUTE')
      and not has_function_privilege('authenticated', 'public.marketplace_card_attempt_close(uuid)', 'EXECUTE')
      and not has_function_privilege('authenticated', 'public.marketplace_card_attempts_due(integer)', 'EXECUTE'), 'nor sets the payment page');
select ok(not has_function_privilege('anon', 'public.marketplace_card_attempt_start(uuid)', 'EXECUTE'), 'anon starts nothing');
select ok(not has_table_privilege('authenticated', 'public.marketplace_payment_attempts', 'SELECT')
      and not has_table_privilege('authenticated', 'public.marketplace_payment_events', 'SELECT'), 'the tables are closed');
select is((select sum(amount_egp) from public.marketplace_ledger_entries), 0::numeric, 'the ledger sums to zero');

select * from finish();
rollback;
