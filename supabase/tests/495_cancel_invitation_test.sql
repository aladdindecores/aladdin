-- pgTAP: a manager cancels a pending invitation, and the retired co-owner entry points are gone.
create extension if not exists pgtap;

begin;
select plan(9);

-- Seed identities (supabase/seed.sql): 11111111 Amina owns Org A (org.members.manage); 22222222 Karim is staff
-- without it; 44444444 Omar belongs to no organization.
update auth.users set email_confirmed_at = now()
  where id in ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222',
               '44444444-4444-4444-8444-444444444444');

create temp table _inv (token text, id uuid);
grant all on _inv to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
insert into _inv (token) select public.invitation_create('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', p_phone => '01002003040');
update _inv set id = (select i.id from public.organization_invitations i where i.token = _inv.token);

set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';
select throws_ok($$ select public.invitation_revoke((select id from _inv)) $$,
  '42501', null, 'staff without org.members.manage cannot cancel an invitation');

set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
select lives_ok($$ select public.invitation_revoke((select id from _inv)) $$, 'a manager cancels the pending invitation');
select is((select status::text from public.organization_invitations where id = (select id from _inv)), 'revoked',
  'the row is kept as revoked');
select throws_ok($$ select public.invitation_revoke((select id from _inv)) $$,
  '22023', null, 'a cancelled invitation cannot be cancelled again');

set local request.jwt.claims = '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}';
select throws_ok($$ select public.invitation_accept((select token from _inv)) $$,
  '22023', 'this invitation is no longer valid', 'its link stops working');

reset role;
select is(has_function_privilege('anon', 'public.invitation_revoke(uuid)', 'execute'), false,
  'anon cannot call invitation_revoke');
select hasnt_function('public', 'org_co_owner_request', 'co-ownership can no longer be requested');
select hasnt_function('public', 'org_co_owner_revoke', 'the co-owner revoke entry point is gone');
select hasnt_function('public', 'my_co_owner_state', 'the co-owner state reader is gone');

select * from finish();
rollback;
