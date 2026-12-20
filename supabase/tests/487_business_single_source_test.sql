-- pgTAP: one account, one business record (20261220090001).
--   A. a business name is filed under the language it is written in;
--   B. organization_name_set: the owner's write path for an unverified business;
--   C. my_account_basics counts the owned business's number as the account's number.

create extension if not exists pgtap;

begin;
select plan(20);

update auth.users set email_confirmed_at = now() where email_confirmed_at is null;

\set hana    '70000001-0000-4000-8000-000000000001'
\set youssef '70000002-0000-4000-8000-000000000002'
\set tarek   '70000003-0000-4000-8000-000000000003'
\set orgE    '9c000000-cccc-4ccc-8ccc-0000000004e1'
\set orgA    '9c000000-cccc-4ccc-8ccc-0000000004a1'
\set orgV    '9c000000-cccc-4ccc-8ccc-0000000004c1'

-- A. filed by language -------------------------------------------------------
insert into public.organizations (id, name, org_type, status, is_verified, contact_phone, created_by) values
  (:'orgE'::uuid, 'Nile Showroom', 'showroom_dealer', 'pending_verification', false, '+201012345678', :'hana'::uuid),
  (:'orgA'::uuid, 'معرض النيل', 'showroom_dealer', 'pending_verification', false, null, :'hana'::uuid),
  (:'orgV'::uuid, 'Verified Works', 'supplier', 'active', true, null, :'hana'::uuid);
with m as (insert into public.memberships (user_id, organization_id, status, accepted_at)
             select :'hana'::uuid, o, 'active', now() from unnest(array[:'orgE'::uuid, :'orgV'::uuid]) o returning id)
insert into public.membership_capabilities (membership_id, capability_key)
  select m.id, 'org.manage' from m;
insert into public.memberships (user_id, organization_id, status, accepted_at)
  values (:'youssef'::uuid, :'orgE'::uuid, 'active', now());

select row_eq(format('select name_ar, name_en from public.organizations where id = %L', :'orgE'),
  row(null::text, 'Nile Showroom'::text), 'an English name is filed as the English name only');
select row_eq(format('select name_ar, name_en from public.organizations where id = %L', :'orgA'),
  row('معرض النيل'::text, null::text), 'an Arabic name is filed as the Arabic name only');

update public.organizations set name = 'Delta Showroom' where id = :'orgA'::uuid;
select row_eq(format('select name_ar, name_en from public.organizations where id = %L', :'orgA'),
  row(null::text, 'Delta Showroom'::text), 'a name-only change moves the language column that mirrored the old name');

update public.organizations set name_ar = 'معرض الدلتا' where id = :'orgA'::uuid;
update public.organizations set name = 'Delta Home' where id = :'orgA'::uuid;
select row_eq(format('select name_ar, name_en from public.organizations where id = %L', :'orgA'),
  row('معرض الدلتا'::text, 'Delta Home'::text), 'a translation the owner wrote survives a name change');

-- B. organization_name_set ---------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"70000001-0000-4000-8000-000000000001","role":"authenticated"}';

select lives_ok(format('select public.organization_name_set(%L, %L, %L)', :'orgE', '  معرض النيل  ', 'Nile Gallery'),
  'the owner sets both names');
select row_eq(format('select name, name_ar, name_en from public.organizations where id = %L', :'orgE'),
  row('Nile Gallery'::text, 'معرض النيل'::text, 'Nile Gallery'::text), 'both stored trimmed; name stays in its language');

select lives_ok(format('select public.organization_name_set(%L, %L, %L)', :'orgE', 'معرض النيل', ''),
  'the English name can be left empty');
select row_eq(format('select name, name_ar, name_en from public.organizations where id = %L', :'orgE'),
  row('معرض النيل'::text, 'معرض النيل'::text, null::text), 'name falls back to the one that exists');

select throws_ok(format('select public.organization_name_set(%L, %L, %L)', :'orgE', ' ', ''),
  '22023', null, 'at least one name is required');
select throws_ok(format('select public.organization_name_set(%L, %L, %L)', :'orgE', '', 'A'),
  '22023', null, 'a one-letter name is refused');
select throws_ok(format('select public.organization_name_set(%L, %L, %L)', :'orgE', repeat('ا', 121), 'Fine'),
  '22023', null, 'a 121-character name is refused');
select throws_ok(format('select public.organization_name_set(%L, %L, %L)', :'orgV', '', 'Renamed'),
  '22023', 'a verified organization name changes only through an identity change request',
  'a verified business cannot rename itself');

set local request.jwt.claims = '{"sub":"70000002-0000-4000-8000-000000000002","role":"authenticated"}';
select throws_ok(format('select public.organization_name_set(%L, %L, %L)', :'orgE', '', 'Hijack'),
  '42501', null, 'a member without org.manage is refused');
set local request.jwt.claims = '{"sub":"70000003-0000-4000-8000-000000000003","role":"authenticated"}';
select throws_ok(format('select public.organization_name_set(%L, %L, %L)', :'orgE', '', 'Hijack'),
  '42501', null, 'the owner of another business is refused');

set local role postgres;
select is(has_function_privilege('anon', 'public.organization_name_set(uuid, text, text)', 'execute'), false,
  'anon cannot execute organization_name_set');
select is((select count(*)::int from public.audit_log where action = 'organization.name_changed' and organization_id = :'orgE'::uuid), 2,
  'each accepted rename is audited');
select is((select name from public.organizations where id = :'orgV'::uuid), 'Verified Works', 'the verified name is unchanged');

-- C. the business number answers the account's phone -------------------------
-- Hana manages several organizations; make orgE the oldest one with a number.
update public.organizations set contact_phone = null
 where id in (select m.organization_id from public.memberships m where m.user_id = :'hana'::uuid and m.organization_id <> :'orgE'::uuid);
update public.profiles set phone_e164 = null where user_id = :'hana'::uuid;

set local role authenticated;
set local request.jwt.claims = '{"sub":"70000001-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.my_account_basics() ->> 'phone', '+201012345678', 'with no profile number, the business number counts');

set local role postgres;
update public.profiles set phone_e164 = '+201112223334' where user_id = :'hana'::uuid;
set local role authenticated;
set local request.jwt.claims = '{"sub":"70000001-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.my_account_basics() ->> 'phone', '+201112223334', 'the profile number wins when there is one');

set local role postgres;
select is((select phone_e164 from public.profiles where user_id = :'youssef'::uuid) is distinct from '+201012345678', true,
  'the business number is never copied to a person''s profile');

select * from finish();
rollback;
