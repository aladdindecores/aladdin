-- pgTAP: an organization confirms its numbers by code (20261221090001).
--   A. surface: private table, service_role-only start/verify;
--   B. who may ask: only a member with org.manage or branch.manage;
--   C. a confirmed number belongs to the organization and changes nothing about the person's sign-in number;
--   D. the owner's own verified sign-in number counts without a code.
create extension if not exists pgtap;

begin;
select plan(26);

\set owner '48800000-0000-4000-8000-000000000001'
\set clerk '48800000-0000-4000-8000-000000000002'
\set other '48800000-0000-4000-8000-000000000003'
\set org   '9c000000-cccc-4ccc-8ccc-000000000488'

create function pg_temp.as_dba() returns void language plpgsql as $$
begin execute 'reset role'; perform set_config('request.jwt.claims', '', true); end $$;
create function pg_temp.call_role(p_role text, p_sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  execute 'set local role ' || p_role;
  execute 'select to_jsonb((' || p_sql || '))' into r;
  perform pg_temp.as_dba();
  return coalesce(r, '{"void":true}'::jsonb);
exception when others then
  perform pg_temp.as_dba();
  return jsonb_build_object('sqlstate', sqlstate, 'msg', sqlerrm);
end $$;
create function pg_temp.mac(p_ch uuid, p_user uuid, p_code text) returns text language sql as $$
  select encode(extensions.hmac(convert_to('otp1|' || p_ch || '|' || p_user || '|business_proof|' || p_code, 'utf8'),
                                convert_to('test-key', 'utf8'), 'sha256'), 'hex') $$;
create function pg_temp.ip() returns text language sql as $$ select encode(extensions.digest('ip488', 'sha256'), 'hex') $$;
create function pg_temp.start(p_user uuid, p_phone text, p_ch uuid, p_code text) returns text language sql as $$
  select pg_temp.call_role('service_role', format('public.phone_verification_start_org(%L,%L,%L,%L,%L,%L,%L)',
    p_user, '9c000000-cccc-4ccc-8ccc-000000000488', p_phone, p_ch, 'k1', pg_temp.mac(p_ch, p_user, p_code), pg_temp.ip())) ->> 'status' $$;
create function pg_temp.verify(p_user uuid, p_ch uuid, p_code text) returns text language sql as $$
  select pg_temp.call_role('service_role', format('public.phone_verification_verify_org(%L,%L,%L,%L::jsonb,%L)',
    p_user, '9c000000-cccc-4ccc-8ccc-000000000488', p_ch, json_build_object('k1', pg_temp.mac(p_ch, p_user, p_code))::text, pg_temp.ip())) ->> 'status' $$;
-- Skip the resend cooldown. Tests only.
create function pg_temp.age(p_user uuid) returns void language sql as $$
  update app.phone_verification_challenges set created_at = created_at - interval '2 minutes', expires_at = expires_at - interval '2 minutes' where user_id = p_user $$;
create function pg_temp.confirmed(p_phone text) returns boolean language sql as $$
  select app.organization_phone_is_confirmed('9c000000-cccc-4ccc-8ccc-000000000488', p_phone) $$;

-- Fixtures -------------------------------------------------------------------
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select v.id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', v.email,
       extensions.crypt('Correct-Horse-1', extensions.gen_salt('bf')), now(), '{}', now(), now()
  from (values (:'owner', 'o488@probe.test'), (:'clerk', 'c488@probe.test'), (:'other', 'x488@probe.test')) v(id, email);
update public.profiles set phone_country_iso2 = 'EG', phone_national = '1048800001', phone_e164 = '+201048800001' where user_id = :'owner';
insert into public.organizations (id, name, org_type, status, is_verified, contact_phone, created_by)
  values (:'org'::uuid, 'Phone Showroom', 'showroom_dealer', 'pending_verification', false, '+201048800010', :'owner'::uuid);
with m as (insert into public.memberships (user_id, organization_id, status, accepted_at)
             values (:'owner'::uuid, :'org'::uuid, 'active', now()) returning id)
insert into public.membership_capabilities (membership_id, capability_key) select id, 'org.manage' from m;
with m as (insert into public.memberships (user_id, organization_id, status, accepted_at)
             values (:'clerk'::uuid, :'org'::uuid, 'active', now()) returning id)
insert into public.membership_capabilities (membership_id, capability_key) select id, 'branch.manage' from m;

-- A. Surface ------------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'app.organization_confirmed_phones'::regclass), 'A1 the table has RLS on');
select ok(not exists (select 1 from information_schema.role_table_grants where table_schema = 'app' and table_name = 'organization_confirmed_phones'
                        and grantee in ('anon', 'authenticated', 'service_role', 'PUBLIC')), 'A2 no API role holds any privilege on it');
select is(pg_temp.call_role('authenticated', format('public.phone_verification_start_org(%L,%L,%L,%L,%L,%L,%L)',
  :'owner', :'org', '+201048800010', gen_random_uuid(), 'k1', repeat('a', 64), repeat('b', 64))) ->> 'sqlstate', '42501', 'A3 a signed-in user cannot call start');
select is(pg_temp.call_role('anon', format('public.phone_verification_verify_org(%L,%L,%L,%L::jsonb,%L)',
  :'owner', :'org', gen_random_uuid(), '{"k1":"' || repeat('a', 64) || '"}', repeat('b', 64))) ->> 'sqlstate', '42501', 'A4 anon cannot call verify');

-- B. Who may ask --------------------------------------------------------------
select is(pg_temp.start(:'owner', '+201048800010', '488a0000-0000-4000-8000-000000000001', '111111'), 'unavailable', 'B1 unavailable while the authority is disabled');
update app.phone_verification_config set enabled = true;
select is(pg_temp.start(:'other', '+201048800010', '488a0000-0000-4000-8000-000000000002', '111111'), 'unavailable', 'B2 a stranger is refused');
select is((select count(*)::int from app.phone_verification_challenges where user_id = :'other'), 0, 'B3 and nothing is written for them');

-- C. Confirm ------------------------------------------------------------------
select is(pg_temp.confirmed('+201048800010'), false, 'C1 the typed business number starts unconfirmed');
select is(pg_temp.call_role('service_role', format('public.phone_verification_start_org(%L,%L,%L,%L,%L,%L,%L)', :'owner', :'org', '+201048800010',
  '488a0000-0000-4000-8000-000000000003', 'k1', pg_temp.mac('488a0000-0000-4000-8000-000000000003', :'owner', '222222'), pg_temp.ip())) ->> 'phone_e164',
  '+201048800010', 'C2 the code goes to the requested number');
select is(pg_temp.verify(:'owner', '488a0000-0000-4000-8000-000000000003', '000000'), 'invalid', 'C3 a wrong code is invalid');
select is(pg_temp.verify(:'owner', '488a0000-0000-4000-8000-000000000003', '222222'), 'verified', 'C4 the right code verifies');
select is(pg_temp.confirmed('+201048800010'), true, 'C5 the number is confirmed for the organization');
select is(pg_temp.verify(:'owner', '488a0000-0000-4000-8000-000000000003', '222222'), 'invalid', 'C6 a code works once');
select is((select phone_verified_at from public.profiles where user_id = :'owner'), null, 'C7 the sign-in number is not verified by this');
select is((select phone_e164 from public.profiles where user_id = :'owner'), '+201048800001', 'C8 and it is not changed');
select pg_temp.age(:'owner');
select is(pg_temp.start(:'owner', '+201048800010', '488a0000-0000-4000-8000-000000000004', '333333'), 'already_verified', 'C9 a confirmed number asks for no code');

select is(pg_temp.start(:'clerk', '+201048800020', '488a0000-0000-4000-8000-000000000005', '444444'), 'challenge_created', 'C10 branch.manage may confirm a number');
delete from public.membership_capabilities where membership_id in (select id from public.memberships where user_id = :'clerk'::uuid);
select is(pg_temp.verify(:'clerk', '488a0000-0000-4000-8000-000000000005', '444444'), 'invalid', 'C11 a capability removed before verify confirms nothing');
select is(pg_temp.confirmed('+201048800020'), false, 'C12 the number stays unconfirmed');

-- D. The owner's verified sign-in number --------------------------------------
select is(pg_temp.confirmed('+201048800001'), false, 'D1 an unverified sign-in number does not count');
update public.profiles set phone_verified_at = now() where user_id = :'owner';
select is(pg_temp.confirmed('+201048800001'), true, 'D2 the verified sign-in number counts without a code');

-- E. Read ---------------------------------------------------------------------
select is(pg_temp.call_role('authenticated', format('public.organization_confirmed_phones(%L)', :'org')) ->> 'sqlstate', '42501', 'E1 a caller with no identity is refused');
set local role authenticated;
set local request.jwt.claims = '{"sub":"48800000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select array(select unnest(public.organization_confirmed_phones('9c000000-cccc-4ccc-8ccc-000000000488')) order by 1)),
  array['+201048800001', '+201048800010'], 'E2 the owner reads the confirmed numbers');
set local request.jwt.claims = '{"sub":"48800000-0000-4000-8000-000000000003","role":"authenticated"}';
select throws_ok($$select public.organization_confirmed_phones('9c000000-cccc-4ccc-8ccc-000000000488')$$, '42501', null, 'E3 a stranger reads nothing');
reset role;
insert into public.membership_capabilities (membership_id, capability_key)
  select id, 'branch.manage' from public.memberships where user_id = :'clerk'::uuid;
set local role authenticated;
set local request.jwt.claims = '{"sub":"48800000-0000-4000-8000-000000000002","role":"authenticated"}';
select is((select public.organization_confirmed_phones('9c000000-cccc-4ccc-8ccc-000000000488')),
  array['+201048800010'], 'E4 another manager never reads the owner''s sign-in number');
reset role;
select pg_temp.age(:'clerk');
select is(pg_temp.start(:'clerk', '+201048800001', '488a0000-0000-4000-8000-000000000006', '555555'), 'challenge_created',
  'E5 another manager is not told that a number is the owner''s verified sign-in number');

select * from finish();
rollback;
