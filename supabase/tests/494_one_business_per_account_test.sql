-- pgTAP: one login holds at most one business (20261223090001_one_business_per_account.sql).
create extension if not exists pgtap;

begin;
select plan(14);

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data,
                        raw_user_meta_data, email_confirmed_at, created_at, updated_at)
select ('94' || lpad(n::text, 6, '0') || '-0000-4000-8000-000000000494')::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'p494-' || n || '@example.test',
       '{"provider":"email","providers":["email"]}'::jsonb,
       jsonb_build_object('display_name', 'P494 ' || n, 'locale', 'en'), now(), now(), now()
from generate_series(1, 7) n;

-- 1 owner of A, 2 member of A, 3 removed from A, 4 owner of an abandoned application,
-- 5 first-business registrant, 6 engineer, 7 suspended member of A.
insert into public.organizations (id, name, org_type, status, created_by) values
  ('94aaaaaa-0000-4000-8000-000000000494', 'P494 A', 'showroom_dealer', 'active',   '94000001-0000-4000-8000-000000000494'),
  ('94bbbbbb-0000-4000-8000-000000000494', 'P494 B', 'supplier',        'active',   '94000006-0000-4000-8000-000000000494'),
  ('94cccccc-0000-4000-8000-000000000494', 'P494 C', 'supplier',        'archived', '94000004-0000-4000-8000-000000000494');

insert into public.memberships (id, user_id, organization_id, status) values
  ('94e00001-0000-4000-8000-000000000494', '94000001-0000-4000-8000-000000000494', '94aaaaaa-0000-4000-8000-000000000494', 'active'),
  ('94e00002-0000-4000-8000-000000000494', '94000002-0000-4000-8000-000000000494', '94aaaaaa-0000-4000-8000-000000000494', 'active'),
  ('94e00003-0000-4000-8000-000000000494', '94000003-0000-4000-8000-000000000494', '94aaaaaa-0000-4000-8000-000000000494', 'revoked'),
  ('94e00004-0000-4000-8000-000000000494', '94000004-0000-4000-8000-000000000494', '94cccccc-0000-4000-8000-000000000494', 'active'),
  ('94e00007-0000-4000-8000-000000000494', '94000007-0000-4000-8000-000000000494', '94aaaaaa-0000-4000-8000-000000000494', 'suspended');

insert into public.membership_capabilities (membership_id, capability_key)
values ('94e00001-0000-4000-8000-000000000494', 'org.manage');

insert into public.onboarding_progress (user_id, selected_track, selected_org_type, account_type_completed_at, completed_at)
values ('94000005-0000-4000-8000-000000000494', 'business', 'supplier', now(), now());
update public.users set primary_account_type = 'engineer' where id = '94000006-0000-4000-8000-000000000494';

select is(app.can_create_or_complete_business('94000001-0000-4000-8000-000000000494'), false, 'an owner cannot create a second business');
select is(app.may_apply_for_organization('94000001-0000-4000-8000-000000000494'), false, 'an owner cannot apply again');
select is(app.can_create_or_complete_business('94000002-0000-4000-8000-000000000494'), false, 'a member cannot create a business');
select is(app.may_apply_for_organization('94000002-0000-4000-8000-000000000494'), false, 'a member cannot apply');
select is(app.may_apply_for_organization('94000007-0000-4000-8000-000000000494'), false, 'a suspended membership still counts');

select throws_ok($$ insert into public.memberships (user_id, organization_id, status)
  values ('94000001-0000-4000-8000-000000000494', '94bbbbbb-0000-4000-8000-000000000494', 'active') $$,
  '23514', 'one_business_per_account', 'an owner cannot join a second business');
select lives_ok($$ insert into public.memberships (user_id, organization_id, status)
  values ('94000002-0000-4000-8000-000000000494', '94bbbbbb-0000-4000-8000-000000000494', 'invited') $$,
  'a pending invitation does not count');
select throws_ok($$ update public.memberships set status = 'active'
  where user_id = '94000002-0000-4000-8000-000000000494' and organization_id = '94bbbbbb-0000-4000-8000-000000000494' $$,
  '23514', 'one_business_per_account', 'activating it for someone who has a business is refused');
select lives_ok($$ insert into public.memberships (user_id, organization_id, status)
  values ('94000003-0000-4000-8000-000000000494', '94bbbbbb-0000-4000-8000-000000000494', 'active') $$,
  'a removed member may join another business');
select is(app.may_apply_for_organization('94000004-0000-4000-8000-000000000494'), true, 'an abandoned application does not count');
select lives_ok($$ insert into public.memberships (user_id, organization_id, status)
  values ('94000004-0000-4000-8000-000000000494', '94bbbbbb-0000-4000-8000-000000000494', 'active') $$,
  'and a new membership is allowed');
select is(app.can_create_or_complete_business('94000005-0000-4000-8000-000000000494'), true, 'a registrant may create the first business');
select is(app.can_create_or_complete_business('94000006-0000-4000-8000-000000000494'), true, 'an engineer with no business may create one');
select ok(not has_function_privilege('authenticated', 'app.account_business_id(uuid)', 'execute'), 'the helper is internal');

select * from finish();
rollback;
