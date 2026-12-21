-- pgTAP: a business account has its own completion percentage (20261221090005).
--   five equal items: name (both languages), logo, CONFIRMED mobile, main branch address with recipient, an activity.
create extension if not exists pgtap;

begin;
select plan(13);

\set owner  '49200000-0000-4000-8000-000000000001'
\set org    '49200000-0000-4000-8000-0000000000a1'
\set br1    '49200000-0000-4000-8000-0000000000b1'
\set br2    '49200000-0000-4000-8000-0000000000b2'
\set person '49200000-0000-4000-8000-000000000002'
\set mob    '49200000-0000-4000-8000-000000000003'
\set morg   '49200000-0000-4000-8000-0000000000a3'

create function pg_temp.pct(p_user uuid) returns int language sql as $$ select (app.profile_completion(p_user) ->> 'percent')::int $$;
create function pg_temp.miss(p_user uuid) returns text[] language sql as $$
  select coalesce(array(select jsonb_array_elements_text(app.profile_completion(p_user) -> 'missing') order by 1), '{}') $$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select v.id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', v.email,
       extensions.crypt('Correct-Horse-1', extensions.gen_salt('bf')), now(), '{}', now(), now()
  from (values (:'owner', 'o492@probe.test'), (:'person', 'p492@probe.test'), (:'mob', 'm492@probe.test')) v(id, email);

-- an e-mail business: names in both languages, a typed number nobody confirmed, no logo, no address, no activity
insert into public.organizations (id, name, name_ar, name_en, org_type, status, is_verified, contact_phone, created_by)
  values (:'org'::uuid, 'Delta Supply', 'دلتا للتوريد', 'Delta Supply', 'supplier', 'pending_verification', false, '+201049200001', :'owner'::uuid);
with m as (insert into public.memberships (user_id, organization_id, status, accepted_at)
             values (:'owner'::uuid, :'org'::uuid, 'active', now()) returning id)
insert into public.membership_capabilities (membership_id, capability_key) select id, 'org.manage' from m;
insert into public.branches (id, organization_id, name, created_at) values (:'br1'::uuid, :'org'::uuid, 'Main', now() - interval '2 days'), (:'br2'::uuid, :'org'::uuid, 'Second', now() - interval '1 day');

select is(pg_temp.pct(:'owner'), 20, '1 a new business starts with the name only');
select is(pg_temp.miss(:'owner'), array['business_address','business_logo','business_phone','organization_activities'], '2 the other four are listed');

-- confirm the number
insert into app.organization_confirmed_phones (organization_id, phone_e164) values (:'org'::uuid, '+201049200001');
select is(pg_temp.pct(:'owner'), 40, '3 confirming the number adds 20');
select ok(not ('business_phone' = any (pg_temp.miss(:'owner'))), '4 business_phone is no longer missing');

-- an address on the SECOND branch does not count; on the main one with a recipient it does
insert into public.business_addresses (id, organization_id, branch_id, governorate_key, area_key, latitude, longitude, recipient_first_name, recipient_last_name, recipient_phone_e164)
  values ('49200000-0000-4000-8000-0000000000c2', :'org'::uuid, :'br2'::uuid, 'cairo', 'maadi', 29.96, 31.25, 'Omar', 'Said', '+201049200001');
select is(pg_temp.pct(:'owner'), 40, '5 only the main branch counts');
insert into public.business_addresses (id, organization_id, branch_id, governorate_key, area_key, latitude, longitude)
  values ('49200000-0000-4000-8000-0000000000c1', :'org'::uuid, :'br1'::uuid, 'cairo', 'maadi', 29.96, 31.25);
select is(pg_temp.pct(:'owner'), 40, '6 an address without a recipient does not count');
update public.business_addresses set recipient_first_name = 'Omar', recipient_last_name = 'Said', recipient_phone_e164 = '+201049200001'
 where id = '49200000-0000-4000-8000-0000000000c1';
select is(pg_temp.pct(:'owner'), 60, '7 the main branch address with a recipient adds 20');

-- an activity
insert into public.organization_activities (organization_id, activity_id) select :'org'::uuid, id from public.activities where key = 'distributor';
select is(pg_temp.pct(:'owner'), 80, '8 an activity adds 20');
select is(pg_temp.miss(:'owner'), array['business_logo'], '9 only the logo is left');

-- a mobile sign-up business: its sign-in number is the business number and already proven
insert into public.organizations (id, name, name_ar, name_en, org_type, status, is_verified, contact_phone, created_by)
  values (:'morg'::uuid, 'Mobi Co', 'موبي', 'Mobi Co', 'supplier', 'pending_verification', false, '+201049200003', :'mob'::uuid);
with m as (insert into public.memberships (user_id, organization_id, status, accepted_at)
             values (:'mob'::uuid, :'morg'::uuid, 'active', now()) returning id)
insert into public.membership_capabilities (membership_id, capability_key) select id, 'org.manage' from m;
update public.profiles set phone_country_iso2 = 'EG', phone_national = '1049200003', phone_e164 = '+201049200003', phone_verified_at = now() where user_id = :'mob';
select ok(not ('business_phone' = any (pg_temp.miss(:'mob'))), '10 a mobile sign-up business starts with its number counted');

-- people and non-owners keep the formula they had
select is(app.profile_completion(:'person'), app.profile_completion_before_business_items(:'person'), '11 a person without a business is unchanged');
select is(app.profile_completion(:'owner') -> 'has_org', 'true'::jsonb, '12 a business reports it has an organization');
select throws_ok(format('set local role authenticated; select app.profile_completion(%L)', :'owner'), '42501', null, '13 the function is not callable by a client');

select * from finish();
rollback;
