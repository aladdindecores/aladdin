-- pgTAP: the supplier delivers, the buyer confirms receipt or reports a problem (20261230180002).
-- Shared seed: Org A 'aaaaaaaa…' = supplier, owner 11111111. Org B 'bbbbbbbb…' = requester, owner 33333333. 44444444 = outsider.
create extension if not exists pgtap;

begin;
select plan(41);

insert into public.membership_capabilities (membership_id, capability_key) values
  ('e1111111-eeee-4eee-8eee-eeeeeeeeeee1', 'catalog.publish'),
  ('e1111111-eeee-4eee-8eee-eeeeeeeeeee1', 'rfq.respond'),
  ('e1111111-eeee-4eee-8eee-eeeeeeeeeee1', 'order.manage'),
  ('e1111111-eeee-4eee-8eee-eeeeeeeeeee1', 'project.write'),
  ('e3333333-eeee-4eee-8eee-eeeeeeeeeee3', 'rfq.create'),
  ('e3333333-eeee-4eee-8eee-eeeeeeeeeee3', 'quote.decide'),
  ('e3333333-eeee-4eee-8eee-eeeeeeeeeee3', 'order.create')
on conflict do nothing;

-- Who may call them at all.
select ok((select bool_and(has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute')
                       and not has_function_privilege('service_role', f, 'execute'))
             from unnest(array['public.mark_order_delivered(uuid,integer)', 'public.confirm_order_receipt(uuid,integer)',
                               'public.report_order_issue(uuid,integer,text)']) f), 'only signed-in users can call the three functions');
select ok(not has_function_privilege('authenticated', 'app.set_order_delivered(uuid)', 'execute'), 'nobody calls the internal step directly');

-- Two confirmed orders: 1 is a plain sale, 2 gets a project.
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
select public.create_product('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Receipt Tile', 'finishing', 'square_meter');
reset role;
create temp table _p as select id as pid, version as pv from public.products where name = 'Receipt Tile';
create temp table _o (n integer primary key, oid uuid);
grant select on _p to authenticated;
grant select, insert on _o to authenticated;
create function pg_temp.v(p_n integer) returns integer language sql security definer as
  $$ select version from public.orders where id = (select oid from pg_temp._o where n = p_n) $$;
create function pg_temp.st(p_n integer) returns text language sql security definer as
  $$ select status::text from public.orders where id = (select oid from pg_temp._o where n = p_n) $$;
grant execute on function pg_temp.v(integer), pg_temp.st(integer) to authenticated;
set local role authenticated;
select public.product_audiences_set((select pid from _p), array['showroom_dealer','supplier','manufacturer','importer','contractor','engineer','installer_technician','end_consumer']);
select public.set_product_published((select pid from _p), true, (select pv from _p));
do $$
declare v_n integer; v_rfq uuid; v_q uuid;
begin
  for v_n in 1..2 loop
    perform set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
    v_rfq := public.create_rfq('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Receipt RFQ ' || v_n);
    perform public.add_rfq_item(v_rfq, (select pid from _p), 10);
    perform public.submit_rfq(v_rfq, (select version from public.rfqs where id = v_rfq));
    perform set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
    v_q := public.create_quotation(v_rfq);
    perform public.set_quotation_item_price((select id from public.quotation_items where quotation_id = v_q), 100);
    perform public.submit_quotation(v_q, (select version from public.quotations where id = v_q));
    perform set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
    perform public.decide_quotation(v_q, true, (select version from public.quotations where id = v_q));
    insert into _o values (v_n, public.create_order_from_quotation(v_q));
  end loop;
end $$;

-- Order 1: a plain sale.
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
select throws_ok($$ select public.mark_order_delivered((select oid from _o where n = 1), pg_temp.v(1)) $$,
  '22023', 'only an in-progress order can be delivered', 'an order that has not started cannot be delivered');
select public.start_order((select oid from _o where n = 1), pg_temp.v(1));
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';
select throws_ok($$ select public.confirm_order_receipt((select oid from _o where n = 1), pg_temp.v(1)) $$,
  '22023', 'only a delivered order can be confirmed', 'the buyer cannot confirm before the supplier delivers');
select throws_ok($$ select public.mark_order_delivered((select oid from _o where n = 1), pg_temp.v(1)) $$,
  '42501', null, 'the buyer cannot mark it delivered');
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
select throws_ok($$ select public.mark_order_delivered((select oid from _o where n = 1), pg_temp.v(1) - 1) $$,
  'VC001', 'order was modified concurrently', 'a stale version is a conflict');
select is(public.mark_order_delivered((select oid from _o where n = 1), pg_temp.v(1)), 3, 'the supplier marks it delivered');
select is(pg_temp.st(1), 'delivered', 'it waits for the buyer');
select ok((select delivered_at is not null and completed_at is null from public.orders where id = (select oid from _o where n = 1)),
  'the delivery time is kept, and the order is not complete');
select throws_ok($$ select public.confirm_order_receipt((select oid from _o where n = 1), pg_temp.v(1)) $$,
  '42501', null, 'the supplier cannot confirm receipt for the buyer');
select throws_ok($$ select public.report_order_issue((select oid from _o where n = 1), pg_temp.v(1), 'Not mine to say') $$,
  '42501', null, 'nor report a problem for them');
set local request.jwt.claims = '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}';
select throws_ok($$ select public.confirm_order_receipt((select oid from _o where n = 1), 0) $$,
  '42501', null, 'an outsider is denied, whatever version they send');

-- A problem sends it back.
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';
select throws_ok($$ select public.report_order_issue((select oid from _o where n = 1), pg_temp.v(1), '  ') $$,
  '22023', 'the problem needs 3 to 1000 characters', 'a problem needs a reason');
select throws_ok($$ select public.report_order_issue((select oid from _o where n = 1), pg_temp.v(1), repeat('x', 1001)) $$,
  '22023', 'the problem needs 3 to 1000 characters', 'and the reason has a limit');
select throws_ok($$ select public.report_order_issue((select oid from _o where n = 1), pg_temp.v(1) - 1, 'Two boxes broken') $$,
  'VC001', 'order was modified concurrently', 'a stale report is a conflict');
select is(public.report_order_issue((select oid from _o where n = 1), pg_temp.v(1), '  Two boxes broken '), 4, 'the buyer reports a problem');
select is(pg_temp.st(1), 'in_progress', 'the order goes back to the supplier');
select ok((select delivered_at is null and issue_note = 'Two boxes broken' and issue_reported_at is not null
             from public.orders where id = (select oid from _o where n = 1)), 'with the reason and its time');
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
select is((select issue_note from public.orders where id = (select oid from _o where n = 1)), 'Two boxes broken', 'the supplier reads the reason');
select lives_ok($$ select public.mark_order_delivered((select oid from _o where n = 1), pg_temp.v(1)) $$, 'the supplier delivers again');

-- Receipt completes it.
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';
select is((public.showroom_home_metrics('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '2000-01-01', '2100-01-01')->>'purchase_orders_active')::int,
  (select count(*)::int from public.order_list where requester_org_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' and status in ('confirmed', 'in_progress', 'delivered')),
  'an order that waits for the buyer still counts as open');
select throws_ok($$ select public.confirm_order_receipt((select oid from _o where n = 1), pg_temp.v(1) - 1) $$,
  'VC001', 'order was modified concurrently', 'a stale confirmation is a conflict');
select is(public.confirm_order_receipt((select oid from _o where n = 1), pg_temp.v(1)), 6, 'the buyer confirms receipt');
select is(pg_temp.st(1), 'completed', 'and the order is complete, with no project');
select ok((select completed_at is not null and issue_note = 'Two boxes broken' from public.orders where id = (select oid from _o where n = 1)),
  'the old problem stays as history');
select throws_ok($$ select public.report_order_issue((select oid from _o where n = 1), pg_temp.v(1), 'Too late') $$,
  '22023', 'a problem can only be reported on a delivered order', 'a completed order does not reopen');

-- Records and notices.
reset role;
select is((select count(*)::int from public.audit_log where subject_id = (select oid from _o where n = 1) and action = 'order.delivered'
             and organization_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 2, 'two deliveries are recorded, on the supplier');
select is((select count(*)::int from public.audit_log where subject_id = (select oid from _o where n = 1) and action in ('order.issue_reported', 'order.completed')
             and organization_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 2, 'the problem and the receipt are recorded, on the buyer');
select is((select count(distinct event_type)::int from public.organization_activity_events where subject_id = (select oid from _o where n = 1)
             and event_type in ('order.delivered', 'order.issue_reported')), 2, 'and both new events reach the activity feed');
select is((select count(*)::int from public.notifications where subject_id = (select oid from _o where n = 1) and event_type = 'order.delivered'
             and recipient_user_id = '33333333-3333-4333-8333-333333333333'), 2, 'the buyer is told of each delivery');
select is((select count(*)::int from public.notifications where subject_id = (select oid from _o where n = 1) and event_type = 'order.issue_reported'
             and recipient_user_id = '11111111-1111-4111-8111-111111111111'), 1, 'the supplier is told of the problem');
select is((select count(*)::int from public.notifications where subject_id = (select oid from _o where n = 1) and event_type = 'order.completed'
             and recipient_user_id = '11111111-1111-4111-8111-111111111111'), 1, 'and of the receipt');

-- Order 2: the project delivers it.
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
select public.start_order((select oid from _o where n = 2), pg_temp.v(2));
select public.create_project_from_order((select oid from _o where n = 2), 'Receipt project');
select throws_ok($$ select public.mark_order_delivered((select oid from _o where n = 2), pg_temp.v(2)) $$,
  '22023', 'complete the project to deliver this order', 'an open project delivers the order, not the button');
select public.activate_project(id, version) from public.projects where order_id = (select oid from _o where n = 2);
select throws_ok($$ select public.complete_project(id, version + 1) from public.projects where order_id = (select oid from _o where n = 2) $$,
  'VC001', 'project was modified concurrently', 'a stale completion is still a conflict');
select lives_ok($$ select public.complete_project(id, version) from public.projects where order_id = (select oid from _o where n = 2) $$,
  'the supplier completes the project');
select is(pg_temp.st(2), 'delivered', 'its order waits for the buyer');
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';
select lives_ok($$ select public.report_order_issue((select oid from _o where n = 2), pg_temp.v(2), 'One wall unfinished') $$, 'the buyer reports a problem');
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
select lives_ok($$ select public.mark_order_delivered((select oid from _o where n = 2), pg_temp.v(2)) $$, 'with the project complete, the supplier delivers again');
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';
select lives_ok($$ select public.confirm_order_receipt((select oid from _o where n = 2), pg_temp.v(2)) $$, 'the buyer confirms');
select is(pg_temp.st(2), 'completed', 'and the order is complete');
select ok(position('old.status <> ''delivered''' in pg_get_functiondef('app.showroom_order_guard()'::regprocedure)) > 0
  , 'the seller authorization guard does not block the buyer''s answer');

select * from finish();
rollback;
