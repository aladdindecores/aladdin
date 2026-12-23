-- pgTAP: one account, one business record (20261220090001).
--   A. a business name is filed under the language it is written in;
--   B. organization_name_set: the owner's write path for an unverified business;
--   C. my_account_basics counts the owned business's number as the account's number.

create extension if not exists pgtap;

begin;

-- This file builds multi-business data that existing databases may still hold; new data cannot be created this way.
-- The one-business guard (20261223090001, tested in 494) is off for this rolled-back test only.
alter table public.memberships disable trigger enforce_one_business;
select plan(30);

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

update public.organizations set name_en = 'Home of Delta' where id = :'orgA'::uuid;
update public.organizations set name = 'New Delta' where id = :'orgA'::uuid;
select row_eq(format('select name_ar, name_en from public.organizations where id = %L', :'orgA'),
  row('معرض الدلتا'::text, 'Home of Delta'::text), 'two translations the owner wrote both survive a name change');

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

-- an owner whose e-mail is not confirmed cannot rename
update auth.users set email_confirmed_at = null where id = :'hana'::uuid;
set local role authenticated;
set local request.jwt.claims = '{"sub":"70000001-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok(format('select public.organization_name_set(%L, %L, %L)', :'orgE', '', 'Unconfirmed'),
  '42501', 'a verified email is required', 'an unconfirmed account cannot rename its business');
set local role postgres;
update auth.users set email_confirmed_at = now() where id = :'hana'::uuid;

-- the older name writer still saves the timezone of a verified business
set local role authenticated;
set local request.jwt.claims = '{"sub":"70000001-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok(format('select public.organization_update_i18n(%L, null, null, %L)', :'orgV', 'Africa/Cairo'),
  'sending no names to a verified business keeps them and saves the rest');
select row_eq(format('select name_ar, name_en, timezone from public.organizations where id = %L', :'orgV'),
  row(null::text, 'Verified Works'::text, 'Africa/Cairo'::text), 'the verified names are kept');

-- D. an approved rename never leaves the old name in the other language ------
set local role postgres;
update public.organizations set name_ar = 'الاسم القديم' where id = :'orgV'::uuid;
create function pg_temp.approve_rename(p_org uuid, p_proposed jsonb) returns void language plpgsql as $f$
declare v_id uuid;
begin
  insert into public.verifications (subject_type, organization_id, verification_type, status, submitted_at, metadata)
  values ('organization', p_org, 'organization_identity', 'submitted', clock_timestamp(), jsonb_build_object('proposed', p_proposed))
  returning id into v_id;
  perform app._apply_identity_change(v) from public.verifications v where v.id = v_id;
  update public.verifications set status = 'cancelled', decided_at = now() where id = v_id;
end $f$;

select pg_temp.approve_rename(:'orgV'::uuid, '{"name":"Delta Works"}');
select row_eq(format('select name, name_ar, name_en from public.organizations where id = %L', :'orgV'),
  row('Delta Works'::text, null::text, 'Delta Works'::text), 'a new English name drops the old Arabic one');
select pg_temp.approve_rename(:'orgV'::uuid, '{"name":"مصنع الدلتا"}');
select row_eq(format('select name, name_ar, name_en from public.organizations where id = %L', :'orgV'),
  row('مصنع الدلتا'::text, 'مصنع الدلتا'::text, null::text), 'a new Arabic name is filed as Arabic and drops the English one');
select pg_temp.approve_rename(:'orgV'::uuid, '{"name":"Nile Works","name_ar":"مصنع النيل"}');
select row_eq(format('select name, name_ar, name_en from public.organizations where id = %L', :'orgV'),
  row('Nile Works'::text, 'مصنع النيل'::text, 'Nile Works'::text), 'both names asked for together are both stored');

-- a request that carries only the two names: the base name follows them
select pg_temp.approve_rename(:'orgV'::uuid, '{"name_en":"Delta Gallery"}');
select row_eq(format('select name, name_ar, name_en from public.organizations where id = %L', :'orgV'),
  row('Delta Gallery'::text, 'مصنع النيل'::text, 'Delta Gallery'::text), 'the base name follows the English name and the Arabic one stays');
select pg_temp.approve_rename(:'orgV'::uuid, '{"name_en":null}');
select row_eq(format('select name, name_ar, name_en from public.organizations where id = %L', :'orgV'),
  row('مصنع النيل'::text, 'مصنع النيل'::text, null::text), 'an emptied name leaves the business under the other one');
set local role authenticated;
set local request.jwt.claims = '{"sub":"70000001-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok(format('select public.organization_identity_change_request(%L, null, %L, %L)', :'orgV', '', ''),
  '22023', 'a business name is required', 'a request cannot empty both names');
set local role postgres;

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
update public.profiles set phone_e164 = null where user_id = :'hana'::uuid;
update public.organizations set contact_phone = '+201099999999' where id = :'orgE'::uuid;
select is((select phone_e164 from public.profiles where user_id = :'hana'::uuid), null::text,
  'changing the business number writes nothing to the owner''s profile');

select * from finish();
rollback;
