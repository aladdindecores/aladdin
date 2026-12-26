-- pgTAP: the Marketplace ledger (ADR-0046, docs/database/marketplace-ledger.md; 20261225090001).
--
--   A. SHAPE     closed tables and functions.
--   B. CASES     the order of the design (products 9,800, delivery 200, commission 490) in three ways of paying.
--   C. POST      idempotent by key; unbalanced and malformed entries are refused.
--   D. REVERSE   once, never a reversal of a reversal.
--   E. HISTORY   append-only.
--
-- Fixtures (seed-pilot): showroom 9c000000-...001, buyer 70000009. The courier is an arbitrary user id.
create extension if not exists pgtap;

begin;
select no_plan();

create function pg_temp.mk_order(p_id uuid) returns void language sql as $$
  insert into public.marketplace_orders (id, checkout_id, idempotency_key, buyer_user_id, seller_organization_id, status, payment_method,
    payment_status, fulfilment, buyer_name, buyer_phone, subtotal_egp, delivery_fee_egp, total_egp, source, stock_state, paid_now_egp, balance_due_egp)
  values (p_id, gen_random_uuid(), 'led-' || p_id::text, '70000009-0000-4000-8000-000000000009', '9c000000-cccc-4ccc-8ccc-000000000001', 'delivered', 'cod',
    'pending', 'pickup', 'Test Buyer', '+201999000009', 9800, 200, 10000, 'v2', 'deducted', 0, 10000);
$$;
select pg_temp.mk_order(('a0000000-0000-4000-8000-00000000000' || n)::uuid) from generate_series(1, 3) n;

-- one line; seller and courier are filled in for the accounts that need them
create function pg_temp.line(p_account text, p_amount numeric) returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('account', p_account, 'amount', p_amount,
    'seller', case when p_account = 'seller_payable' then '9c000000-cccc-4ccc-8ccc-000000000001' end,
    'courier', case when p_account = 'courier_cash' then 'c0000000-0000-4000-8000-000000000001' end));
$$;
create function pg_temp.post(p_kind text, p_n integer, variadic p_lines jsonb[]) returns uuid language sql as $$
  select app.marketplace_ledger_post(p_kind, ('a0000000-0000-4000-8000-00000000000' || p_n)::uuid, p_kind || ':' || p_n, to_jsonb(p_lines));
$$;
create function pg_temp.order_sum(p_n integer, p_account text) returns numeric language sql as $$
  select coalesce(sum(e.amount_egp), 0) from public.marketplace_ledger_entries e join public.marketplace_ledger_transactions t on t.id = e.transaction_id
   where t.order_id = ('a0000000-0000-4000-8000-00000000000' || p_n)::uuid and e.account = p_account;
$$;

-- A. SHAPE
select is((select count(*)::int from pg_class where relrowsecurity
            and oid in ('public.marketplace_ledger_transactions'::regclass, 'public.marketplace_ledger_entries'::regclass)), 2, 'RLS is on');
select ok(not exists (
    select 1 from unnest(array['anon', 'authenticated', 'service_role']) r(role)
     cross join unnest(array['public.marketplace_ledger_transactions', 'public.marketplace_ledger_entries']) t(name)
     where has_table_privilege(r.role, t.name, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')), 'no client role touches the tables');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname like 'marketplace\_ledger\_%'), 4, 'four ledger functions');
select ok(not exists (
    select 1 from unnest(array['anon', 'authenticated', 'service_role']) r(role)
     cross join pg_proc p
     where p.pronamespace = 'app'::regnamespace and p.proname like 'marketplace\_ledger\_%'
       and has_function_privilege(r.role, p.oid, 'EXECUTE')), 'no client role executes a ledger function');

-- B. CASES
select is(app.marketplace_ledger_seller_balance('9c000000-cccc-4ccc-8ccc-000000000001'), 0::numeric, 'a showroom starts at zero');

select lives_ok($$ select pg_temp.post('collect', 1, pg_temp.line('courier_cash', 10000), pg_temp.line('buyer_held', -10000)) $$, 'courier: collect');
select is(app.marketplace_ledger_courier_cash('c0000000-0000-4000-8000-000000000001'), 10000::numeric, 'courier: the cash is with the courier');
select lives_ok($$ select pg_temp.post('handover', 1, pg_temp.line('platform_cash', 10000), pg_temp.line('courier_cash', -10000)) $$, 'courier: hand over');
select is(app.marketplace_ledger_courier_cash('c0000000-0000-4000-8000-000000000001'), 0::numeric, 'courier: nothing left with the courier');
select lives_ok($$ select pg_temp.post('settle', 1, pg_temp.line('buyer_held', 10000), pg_temp.line('seller_payable', -9310),
  pg_temp.line('commission_income', -490), pg_temp.line('delivery_income', -200)) $$, 'courier: settle');
select is(app.marketplace_ledger_seller_balance('9c000000-cccc-4ccc-8ccc-000000000001'), 9310::numeric, 'courier: Aladdin owes the showroom 9,310');

select lives_ok($$ select pg_temp.post('collect', 2, pg_temp.line('seller_payable', 10000), pg_temp.line('buyer_held', -10000)) $$, 'showroom cash: collect');
select lives_ok($$ select pg_temp.post('settle', 2, pg_temp.line('buyer_held', 10000), pg_temp.line('seller_payable', -9510), pg_temp.line('commission_income', -490)) $$, 'showroom cash: settle');
select is(-pg_temp.order_sum(2, 'seller_payable'), -490::numeric, 'showroom cash: the showroom owes 490');

select lives_ok($$ select pg_temp.post('deposit', 3, pg_temp.line('platform_cash', 2940), pg_temp.line('buyer_held', -2940)) $$, 'deposit: receive');
select lives_ok($$ select pg_temp.post('collect', 3, pg_temp.line('seller_payable', 7060), pg_temp.line('buyer_held', -7060)) $$, 'deposit: collect the rest');
select lives_ok($$ select pg_temp.post('settle', 3, pg_temp.line('buyer_held', 10000), pg_temp.line('seller_payable', -9510), pg_temp.line('commission_income', -490)) $$, 'deposit: settle');
select is(-pg_temp.order_sum(3, 'seller_payable'), 2450::numeric, 'deposit: Aladdin owes the showroom 2,450');

select is((select sum(amount_egp) from public.marketplace_ledger_entries), 0::numeric, 'everything sums to zero');
select is(array[pg_temp.order_sum(1, 'buyer_held'), pg_temp.order_sum(2, 'buyer_held'), pg_temp.order_sum(3, 'buyer_held')], array[0, 0, 0]::numeric[], 'no buyer money is left unassigned');
select is(app.marketplace_ledger_seller_balance('9c000000-cccc-4ccc-8ccc-000000000001'), 11270::numeric, 'the balance adds the three orders');

-- C. POST
select is(pg_temp.post('deposit', 3, pg_temp.line('platform_cash', 2940), pg_temp.line('buyer_held', -2940)),
          (select id from public.marketplace_ledger_transactions where idempotency_key = 'deposit:3'), 'the same event twice returns the first transaction');
select is((select count(*)::int from public.marketplace_ledger_entries e join public.marketplace_ledger_transactions t on t.id = e.transaction_id
            where t.idempotency_key = 'deposit:3'), 2, 'and adds no line');
select is(pg_temp.post('deposit', 3, pg_temp.line('platform_cash', 2940.00), pg_temp.line('buyer_held', -2940.00)),
          (select id from public.marketplace_ledger_transactions where idempotency_key = 'deposit:3'), '2940.00 is the same amount as 2940');
select throws_ok($$ select pg_temp.post('deposit', 3, pg_temp.line('platform_cash', 2941), pg_temp.line('buyer_held', -2941)) $$, '22023', 'mp:ledger_key_conflict', 'the same key with another amount is refused');
select throws_ok($$ select pg_temp.post('extra', 3, pg_temp.line('platform_cash', 100.01), pg_temp.line('buyer_held', -100)) $$, '22023', 'mp:ledger_unbalanced', 'lines that do not sum to zero are refused');

create function pg_temp.invalid(p_entries jsonb, p_label text) returns text language sql as $$
  select throws_ok(format('select app.marketplace_ledger_post(''extra'', ''a0000000-0000-4000-8000-000000000001'', ''extra:x'', %L::jsonb)', p_entries),
                   '22023', 'mp:ledger_entry_invalid', 'refused: ' || p_label);
$$;
select pg_temp.invalid('[]', 'no line');
select pg_temp.invalid('{}', 'not a list');
select pg_temp.invalid(null, 'nothing');
select pg_temp.invalid(jsonb_build_array(pg_temp.line('platform_cash', 5)), 'one line');
select pg_temp.invalid(jsonb_build_array(pg_temp.line('platform_cash', 0), pg_temp.line('buyer_held', 0)), 'amount 0');
select pg_temp.invalid(jsonb_build_array(pg_temp.line('platform_cash', 1.234), pg_temp.line('buyer_held', -1.234)), 'three decimals');
select pg_temp.invalid('[{"account":"platform_cash","amount":"5"},{"account":"buyer_held","amount":-5}]', 'an amount that is text');
select pg_temp.invalid(jsonb_build_array(pg_temp.line('bank', 5), pg_temp.line('buyer_held', -5)), 'an unknown account');
select pg_temp.invalid('[{"account":"seller_payable","amount":5},{"account":"buyer_held","amount":-5}]', 'a showroom account without the showroom');
select pg_temp.invalid('[{"account":"courier_cash","amount":5},{"account":"buyer_held","amount":-5}]', 'a courier account without the courier');
select pg_temp.invalid('[{"account":"platform_cash","amount":5,"seller":"9c000000-cccc-4ccc-8ccc-000000000001"},{"account":"buyer_held","amount":-5}]', 'a showroom on an account that takes none');
select pg_temp.invalid('[{"account":"seller_payable","amount":5,"seller":"x"},{"account":"buyer_held","amount":-5}]', 'a showroom that is not an id');
select throws_ok($$ select app.marketplace_ledger_post('extra', null, 'extra:y', jsonb_build_array(pg_temp.line('platform_cash', 5), pg_temp.line('buyer_held', -5))) $$,
                 '22023', 'mp:ledger_entry_invalid', 'refused: buyer money without an order');
select is((select count(*)::int from public.marketplace_ledger_transactions where kind = 'extra'), 0, 'a refused post leaves nothing behind');
select lives_ok($$ select app.marketplace_ledger_post('payout', null, 'payout:1', jsonb_build_array(pg_temp.line('seller_payable', 100), pg_temp.line('platform_cash', -100))) $$, 'a payout needs no order');
select is(app.marketplace_ledger_seller_balance('9c000000-cccc-4ccc-8ccc-000000000001'), 11170::numeric, 'a payout lowers what Aladdin owes');

-- D. REVERSE
select set_config('t.settle', (select id::text from public.marketplace_ledger_transactions where idempotency_key = 'settle:1'), true);
select set_config('t.rev', app.marketplace_ledger_reverse(current_setting('t.settle')::uuid, 'undo:1', null, 'settled by mistake')::text, true);
select is(app.marketplace_ledger_seller_balance('9c000000-cccc-4ccc-8ccc-000000000001'), 1860::numeric, 'a reversal takes the 9,310 back');
select is(pg_temp.order_sum(1, 'buyer_held'), -10000::numeric, 'and the buyer money is held again');
select is((select kind || ':' || (order_id = 'a0000000-0000-4000-8000-000000000001')::text from public.marketplace_ledger_transactions where id = current_setting('t.rev')::uuid),
          'reversal:true', 'the reversal belongs to the same order');
select is(app.marketplace_ledger_reverse(current_setting('t.settle')::uuid, 'undo:1', null, 'settled by mistake')::text, current_setting('t.rev'), 'the same reversal twice returns the first');
select throws_ok($$ select app.marketplace_ledger_reverse(current_setting('t.settle')::uuid, 'undo:2', null, 'again') $$, '22023', 'mp:ledger_already_reversed', 'a transaction is reversed once');
select throws_ok($$ select app.marketplace_ledger_reverse(current_setting('t.rev')::uuid, 'undo:3', null, 'back') $$, '22023', 'mp:ledger_not_reversible', 'a reversal is not reversed');
select throws_ok($$ select app.marketplace_ledger_reverse(gen_random_uuid(), 'undo:4', null, 'unknown') $$, '22023', 'mp:ledger_not_found', 'an unknown transaction is refused');
select throws_ok($$ select app.marketplace_ledger_reverse(current_setting('t.settle')::uuid, 'collect:1', null, 'a used key') $$, '22023', 'mp:ledger_key_conflict', 'a key of another transaction is refused');

-- E. HISTORY
select throws_ok($$ update public.marketplace_ledger_transactions set note = 'x' $$, '23514', null, 'a transaction is never edited');
select throws_ok($$ delete from public.marketplace_ledger_transactions $$, '23514', null, 'a transaction is never deleted');
select throws_ok($$ update public.marketplace_ledger_entries set amount_egp = 1 $$, '23514', null, 'a line is never edited');
select throws_ok($$ delete from public.marketplace_ledger_entries $$, '23514', null, 'a line is never deleted');

select * from finish();
rollback;
