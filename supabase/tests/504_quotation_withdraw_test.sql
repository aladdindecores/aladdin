-- pgTAP: the supplier withdraws a sent quotation (20261230110002).
-- Shared seed: Org A 'aaaaaaaa…' = supplier, owner 11111111. Org B 'bbbbbbbb…' = requester, owner 33333333. 44444444 = outsider.
create extension if not exists pgtap;

begin;
select plan(26);

insert into public.membership_capabilities (membership_id, capability_key) values
  ('e1111111-eeee-4eee-8eee-eeeeeeeeeee1', 'catalog.publish'),
  ('e1111111-eeee-4eee-8eee-eeeeeeeeeee1', 'rfq.respond'),
  ('e3333333-eeee-4eee-8eee-eeeeeeeeeee3', 'rfq.create'),
  ('e3333333-eeee-4eee-8eee-eeeeeeeeeee3', 'quote.decide')
on conflict do nothing;

-- Who may call it at all.
select ok(has_function_privilege('authenticated', 'public.withdraw_quotation(uuid,integer)', 'execute'), 'signed-in users can call it');
select ok(not has_function_privilege('anon', 'public.withdraw_quotation(uuid,integer)', 'execute'), 'signed-out visitors cannot');
select ok(not has_function_privilege('service_role', 'public.withdraw_quotation(uuid,integer)', 'execute'), 'service_role cannot');

-- A priced draft on a sent request.
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
select public.create_product('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Withdraw Tile', 'finishing', 'square_meter');
reset role;
create temp table _p as select id as pid, version as pv from public.products where name = 'Withdraw Tile';
grant select on _p to authenticated;
set local role authenticated;
select public.product_audiences_set((select pid from _p), array['showroom_dealer','supplier','manufacturer','importer','contractor','engineer','installer_technician','end_consumer']);
select public.set_product_published((select pid from _p), true, (select pv from _p));
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';
select public.create_rfq('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Withdraw RFQ');
reset role;
create temp table _r as select id as rid, version as rv from public.rfqs where title = 'Withdraw RFQ';
grant select on _r to authenticated;
set local role authenticated;
select public.add_rfq_item((select rid from _r), (select pid from _p), 10);
select public.submit_rfq((select rid from _r), (select version from public.rfqs where id = (select rid from _r)));
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
select public.create_quotation((select rid from _r));
reset role;
create temp table _q as select id as qid from public.quotations where rfq_id = (select rid from _r);
grant select on _q to authenticated;
create function pg_temp.v() returns integer language sql security definer as
  $$ select version from public.quotations where id = (select qid from pg_temp._q) $$;
grant execute on function pg_temp.v() to authenticated;
set local role authenticated;

select throws_ok($$ select public.withdraw_quotation((select qid from _q), pg_temp.v()) $$,
  '22023', 'only a submitted quotation can be withdrawn', 'a draft cannot be withdrawn');

select public.set_quotation_item_price((select id from public.quotation_items where quotation_id = (select qid from _q)), 100);
select public.submit_quotation((select qid from _q), pg_temp.v());

-- Refusals leave it submitted.
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';
select throws_ok($$ select public.withdraw_quotation((select qid from _q), pg_temp.v()) $$,
  '42501', null, 'the buyer cannot withdraw it');
set local request.jwt.claims = '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}';
select throws_ok($$ select public.withdraw_quotation((select qid from _q), 0) $$,
  '42501', null, 'an outsider is denied, whatever version they send');
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
select throws_ok($$ select public.withdraw_quotation((select qid from _q), pg_temp.v() - 1) $$,
  'VC001', 'quotation was modified concurrently', 'a stale version is a conflict');
select is((select status::text from public.quotations where id = (select qid from _q)), 'submitted', 'the refusals changed nothing');

-- An expired quotation is exactly the one a supplier needs to take back.
reset role;
update public.quotations set validity_date = (now() at time zone 'Africa/Cairo')::date - 1 where id = (select qid from _q);
create temp table _v as select pg_temp.v() as before;
grant select on _v to authenticated;
set local role authenticated;
select is(public.withdraw_quotation((select qid from _q), pg_temp.v()), (select before + 1 from _v), 'the supplier withdraws an expired quotation');
select is((select status::text from public.quotations where id = (select qid from _q)), 'withdrawn', 'it is withdrawn, not rejected');
select ok((select decided_at is null and decided_by is null from public.quotations where id = (select qid from _q)), 'no buyer decision is recorded');
select is((select status::text from public.rfqs where id = (select rid from _r)), 'submitted', 'the request waits for a price again');
select throws_ok($$ select public.withdraw_quotation((select qid from _q), pg_temp.v()) $$,
  '22023', 'only a submitted quotation can be withdrawn', 'it cannot be withdrawn twice');

set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';
select is((select status::text from public.quotations where id = (select qid from _q)), 'withdrawn', 'the buyer still sees it, as withdrawn');
select throws_ok($$ select public.decide_quotation((select qid from _q), true, pg_temp.v()) $$,
  '22023', 'only a submitted quotation can be decided', 'the buyer cannot accept it');
select throws_ok($$ select public.decide_quotation((select qid from _q), false, pg_temp.v()) $$,
  '22023', 'only a submitted quotation can be decided', 'nor reject it');

-- Records and notice.
reset role;
select is((select count(*)::int from public.audit_log where action = 'quotation.withdrawn' and subject_id = (select qid from _q)
             and organization_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, 'one audit row, on the supplier');
select is((select count(*)::int from public.organization_activity_events where event_type = 'quotation.withdrawn' and subject_id = (select qid from _q)
             and organization_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, 'and one line in the supplier''s activity feed');
select is((select count(*)::int from public.notifications where event_type = 'quotation.withdrawn' and subject_id = (select qid from _q)
             and recipient_user_id = '33333333-3333-4333-8333-333333333333'), 1, 'the buyer is told');
select is((select count(*)::int from public.notifications where event_type = 'quotation.withdrawn' and subject_id = (select qid from _q)
             and recipient_user_id = '11111111-1111-4111-8111-111111111111'), 0, 'the supplier is not');

-- A new quotation, and only one.
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
select lives_ok($$ select public.create_quotation((select rid from _r)) $$, 'the supplier can quote the same request again');
select throws_ok($$ select public.create_quotation((select rid from _r)) $$,
  '23505', null, 'there is still only one live quotation at a time');
reset role;
truncate _q;
insert into _q select id from public.quotations where rfq_id = (select rid from _r) and status = 'draft';
set local role authenticated;
select public.set_quotation_item_price((select id from public.quotation_items where quotation_id = (select qid from _q)), 90);
select public.submit_quotation((select qid from _q), pg_temp.v());
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';
select lives_ok($$ select public.decide_quotation((select qid from _q), true, pg_temp.v()) $$, 'the buyer accepts the new one');
select is((select status::text from public.rfqs where id = (select rid from _r)), 'closed', 'and the request closes');
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
select throws_ok($$ select public.withdraw_quotation((select qid from _q), pg_temp.v()) $$,
  '22023', 'only a submitted quotation can be withdrawn', 'an accepted quotation cannot be withdrawn');
select is((select status::text from public.quotations where id = (select qid from _q)), 'accepted', 'it stays accepted');

select * from finish();
rollback;
