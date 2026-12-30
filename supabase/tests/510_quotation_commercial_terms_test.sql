-- pgTAP: discount, tax, transport and payment terms on a quotation, frozen on the order (20261230170001).
-- Shared seed: Org A 'aaaaaaaa…' = supplier, owner 11111111. Org B 'bbbbbbbb…' = requester, owner 33333333. 44444444 = outsider.
create extension if not exists pgtap;

begin;
select plan(29);

insert into public.membership_capabilities (membership_id, capability_key) values
  ('e1111111-eeee-4eee-8eee-eeeeeeeeeee1', 'catalog.publish'),
  ('e1111111-eeee-4eee-8eee-eeeeeeeeeee1', 'rfq.respond'),
  ('e3333333-eeee-4eee-8eee-eeeeeeeeeee3', 'rfq.create'),
  ('e3333333-eeee-4eee-8eee-eeeeeeeeeee3', 'quote.decide'),
  ('e3333333-eeee-4eee-8eee-eeeeeeeeeee3', 'order.create')
on conflict do nothing;

select ok(has_function_privilege('authenticated', 'public.set_quotation_terms(uuid,integer,text,numeric,numeric,text,numeric,boolean,text,numeric,integer,text)', 'execute'), 'signed-in users can call it');
select ok(not has_function_privilege('anon', 'public.set_quotation_terms(uuid,integer,text,numeric,numeric,text,numeric,boolean,text,numeric,integer,text)', 'execute'), 'signed-out visitors cannot');

-- A draft of 10 units at 1000 = 10,000.
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
select public.create_product('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Terms Tile', 'finishing', 'square_meter');
reset role;
create temp table _p as select id as pid, version as pv from public.products where name = 'Terms Tile';
grant select on _p to authenticated;
set local role authenticated;
select public.product_audiences_set((select pid from _p), array['showroom_dealer','supplier','manufacturer','importer','contractor','engineer','installer_technician','end_consumer']);
select public.set_product_published((select pid from _p), true, (select pv from _p));
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';
select public.create_rfq('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Terms RFQ');
reset role;
create temp table _r as select id as rid, version as rv from public.rfqs where title = 'Terms RFQ';
grant select on _r to authenticated;
set local role authenticated;
select public.add_rfq_item((select rid from _r), (select pid from _p), 10);
select public.submit_rfq((select rid from _r), (select rv from _r));
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
select public.create_quotation((select rid from _r));
reset role;
create temp table _q as select id as qid from public.quotations where rfq_id = (select rid from _r);
grant select on _q to authenticated;
create function pg_temp.v() returns integer language sql security definer as
  $$ select version from public.quotations where id = (select qid from pg_temp._q) $$;
create function pg_temp.sums() returns text language sql security definer as
  $$ select concat_ws(' ', subtotal, discount_amount, transport_amount, tax_amount, total) from public.quotations where id = (select qid from pg_temp._q) $$;
grant execute on function pg_temp.v(), pg_temp.sums() to authenticated;
set local role authenticated;
select public.set_quotation_item_price((select id from public.quotation_items where quotation_id = (select qid from _q)), 1000);
select is(pg_temp.sums(), '10000.00 0.00 0.00 10000.00', 'with no terms the total is the goods, and transport is not stated');

-- The arithmetic.
select lives_ok($$ select public.set_quotation_terms((select qid from _q), pg_temp.v(), p_transport_amount => 1000, p_tax_mode => 'added', p_tax_rate => 14, p_tax_on_transport => true) $$, 'tax on goods and transport');
select is(pg_temp.sums(), '10000.00 0.00 1000.00 1540.00 12540.00', 'is 14% of 11,000');
select public.set_quotation_terms((select qid from _q), pg_temp.v(), p_transport_amount => 1000, p_tax_mode => 'added', p_tax_rate => 14);
select is(pg_temp.sums(), '10000.00 0.00 1000.00 1400.00 12400.00', 'tax on the goods only');
select public.set_quotation_terms((select qid from _q), pg_temp.v(), 'percent', 5, 1000, 'added', 14);
select is(pg_temp.sums(), '10000.00 500.00 1000.00 1330.00 11830.00', 'a percentage discount comes off before the tax');
select public.set_quotation_item_price((select id from public.quotation_items where quotation_id = (select qid from _q)), 2000);
select is(pg_temp.sums(), '20000.00 1000.00 1000.00 2660.00 22660.00', 'a new price recomputes the discount and the tax');
select public.set_quotation_terms((select qid from _q), pg_temp.v(), 'amount', 2000, 0, 'included');
select is(pg_temp.sums(), '20000.00 2000.00 0.00 0.00 18000.00', 'an amount discount, free transport, and prices that include tax add nothing');

-- Refusals change nothing.
select throws_ok($$ select public.set_quotation_terms((select qid from _q), pg_temp.v(), 'percent', 100) $$, '22023', 'the quotation terms are not valid', 'a 100% discount');
select throws_ok($$ select public.set_quotation_terms((select qid from _q), pg_temp.v(), 'amount', -5) $$, '22023', null, 'a negative discount');
select throws_ok($$ select public.set_quotation_terms((select qid from _q), pg_temp.v(), null, 5) $$, '22023', null, 'a discount without its kind');
select throws_ok($$ select public.set_quotation_terms((select qid from _q), pg_temp.v(), p_transport_amount => -1) $$, '22023', null, 'negative transport');
select throws_ok($$ select public.set_quotation_terms((select qid from _q), pg_temp.v(), p_tax_mode => 'added') $$, '22023', null, 'added tax without a rate');
select throws_ok($$ select public.set_quotation_terms((select qid from _q), pg_temp.v(), p_tax_mode => 'included', p_tax_rate => 14) $$, '22023', null, 'a rate on prices that include tax');
select throws_ok($$ select public.set_quotation_terms((select qid from _q), pg_temp.v(), p_payment_terms => 'credit') $$, '22023', null, 'credit without days');
select throws_ok($$ select public.set_quotation_terms((select qid from _q), pg_temp.v(), p_payment_terms => 'barter') $$, '22023', null, 'an unknown payment term');
select throws_ok($$ select public.set_quotation_terms((select qid from _q), 999) $$, 'VC001', null, 'a stale version');
select is(pg_temp.sums(), '20000.00 2000.00 0.00 0.00 18000.00', 'and the terms are as they were');
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';
select throws_ok($$ select public.set_quotation_terms((select qid from _q), pg_temp.v()) $$, '42501', null, 'the buyer cannot set them');
set local request.jwt.claims = '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}';
select throws_ok($$ select public.set_quotation_terms((select qid from _q), pg_temp.v()) $$, '42501', null, 'an outsider cannot');

-- Sending.
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
select public.set_quotation_terms((select qid from _q), pg_temp.v(), 'amount', 20000);
select throws_ok($$ select public.submit_quotation((select qid from _q), pg_temp.v()) $$, '22023', 'the discount must be less than the goods total', 'a discount cannot swallow the goods');
select public.set_quotation_terms((select qid from _q), pg_temp.v(), 'percent', 5, 1000, 'added', 14, true, 'advance_balance', 30, null, '  Balance by cheque ');
select lives_ok($$ select public.submit_quotation((select qid from _q), pg_temp.v()) $$, 'a complete quotation is sent');
select throws_ok($$ select public.set_quotation_terms((select qid from _q), pg_temp.v()) $$, '22023', 'only a draft quotation can be edited', 'and its terms are closed');

-- The buyer reads them, accepts, and the order keeps them.
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';
select is((select concat_ws(' ', total, tax_rate, payment_terms, payment_advance_percent, payment_note) from public.quotations where id = (select qid from _q)),
  '22800.00 14.00 advance_balance 30.00 Balance by cheque', 'the buyer sees the total and the terms');
select public.decide_quotation((select qid from _q), true, pg_temp.v());
select lives_ok($$ select public.create_order_from_quotation((select qid from _q)) $$, 'the buyer creates the order');
reset role;
select is(
  (select row(o.subtotal, o.discount_type, o.discount_value, o.discount_amount, o.transport_amount, o.tax_mode, o.tax_rate, o.tax_on_transport, o.tax_amount, o.total,
              o.payment_terms, o.payment_advance_percent, o.payment_credit_days, o.payment_note)::text from public.orders o where o.quotation_id = (select qid from _q)),
  (select row(q.subtotal, q.discount_type, q.discount_value, q.discount_amount, q.transport_amount, q.tax_mode, q.tax_rate, q.tax_on_transport, q.tax_amount, q.total,
              q.payment_terms, q.payment_advance_percent, q.payment_credit_days, q.payment_note)::text from public.quotations q where q.id = (select qid from _q)),
  'the order carries exactly the accepted terms');
select is((select params ->> 'total' from public.notifications where event_type = 'quotation.submitted' and subject_id = (select qid from _q) limit 1),
  '22800.00', 'the buyer was notified of the final total');
select cmp_ok((select count(*)::int from public.audit_log where action = 'quotation.updated' and subject_id = (select qid from _q)), '>', 0, 'changes to the terms are audited');

select * from finish();
rollback;
