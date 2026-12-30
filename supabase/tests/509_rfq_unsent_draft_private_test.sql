-- pgTAP: a request that was never sent stays private to the buyer after it is cancelled (20261230160001).
-- Shared seed: Org A 'aaaaaaaa…' = supplier, owner 11111111. Org B 'bbbbbbbb…' = requester, owner 33333333.
create extension if not exists pgtap;

begin;
select plan(14);

insert into public.membership_capabilities (membership_id, capability_key) values
  ('e1111111-eeee-4eee-8eee-eeeeeeeeeee1', 'catalog.publish'),
  ('e1111111-eeee-4eee-8eee-eeeeeeeeeee1', 'rfq.respond'),
  ('e1111111-eeee-4eee-8eee-eeeeeeeeeee1', 'conversation.participate'),
  ('e3333333-eeee-4eee-8eee-eeeeeeeeeee3', 'rfq.create'),
  ('e3333333-eeee-4eee-8eee-eeeeeeeeeee3', 'conversation.participate')
on conflict do nothing;

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
select public.create_product('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Unsent Tile', 'finishing', 'square_meter');
reset role;
create temp table _p as select id as pid, version as pv from public.products where name = 'Unsent Tile';
grant select on _p to authenticated;
set local role authenticated;
select public.product_audiences_set((select pid from _p), array['showroom_dealer','supplier','manufacturer','importer','contractor','engineer','installer_technician','end_consumer']);
select public.set_product_published((select pid from _p), true, (select pv from _p));

-- Two requests with a line each: one is sent, one never is.
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';
select public.create_rfq('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Never sent');
select public.create_rfq('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Sent then cancelled');
reset role;
create temp table _r as select
  (select id from public.rfqs where title = 'Never sent') as unsent,
  (select id from public.rfqs where title = 'Sent then cancelled') as sent;
grant select on _r to authenticated;
set local role authenticated;
select public.add_rfq_item((select unsent from _r), (select pid from _p), 3);
select public.add_rfq_item((select sent from _r), (select pid from _p), 5);
select public.submit_rfq((select sent from _r), (select version from public.rfqs where id = (select sent from _r)));
select lives_ok($$ select public.cancel_rfq((select unsent from _r)) $$, 'the buyer cancels a draft');
select lives_ok($$ select public.cancel_rfq((select sent from _r)) $$, 'and a sent request');

-- The buyer keeps both.
select is((select status::text from public.rfqs where id = (select unsent from _r)), 'cancelled', 'the buyer still sees the cancelled draft');
select is((select count(*)::int from public.rfq_items where rfq_id = (select unsent from _r)), 1, 'with its line');
select throws_ok($$ select public.open_conversation('rfq', (select unsent from _r)) $$,
  '22023', 'this subject is not yet visible to both parties', 'the buyer cannot open a chat with the supplier about it');
select lives_ok($$ select public.open_conversation('rfq', (select sent from _r)) $$, 'a chat about the sent one still opens');

-- The supplier sees only the one that was sent.
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
select is((select count(*)::int from public.rfqs where id = (select unsent from _r)), 0, 'the supplier cannot read the cancelled draft');
select is((select count(*)::int from public.rfq_list where id = (select unsent from _r)), 0, 'nor find it in the list');
select is((select count(*)::int from public.rfq_items where rfq_id = (select unsent from _r)), 0, 'nor read its lines');
select is((select status::text from public.rfqs where id = (select sent from _r)), 'cancelled', 'the supplier still sees the sent one as cancelled');
select is((select count(*)::int from public.rfq_items where rfq_id = (select sent from _r)), 1, 'with its line');

reset role;
select is((select count(*)::int from public.notifications where subject_id = (select unsent from _r)), 0, 'nobody is notified about the cancelled draft');
select is((select count(*)::int from public.notifications where event_type = 'rfq.cancelled' and subject_id = (select sent from _r)
             and recipient_user_id = '11111111-1111-4111-8111-111111111111'), 1, 'the supplier is notified that the sent one was cancelled');
select is((select count(*)::int from public.audit_log where action = 'rfq.cancelled' and subject_id in (select unsent from _r union select sent from _r)), 2, 'both cancellations are audited');

select * from finish();
rollback;
