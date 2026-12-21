-- pgTAP: a number confirmed by a second account is allowed and Admin is told (20261221100001).
--   A. surface: the trigger function is not callable by any API role;
--   B. a first holder writes no audit row;
--   C. a second account confirming the same number is accepted and one audit row is written, with the last four digits only;
--   D. the same person re-using their own number (own organizations, own extra number) is not a duplicate;
--   E. a number that is another person's verified sign-in number counts as held.
create extension if not exists pgtap;

begin;
select plan(10);

\set ua  '49300000-0000-4000-8000-000000000001'
\set ub  '49300000-0000-4000-8000-000000000002'
\set uc  '49300000-0000-4000-8000-000000000003'
\set org1 '9c000000-cccc-4ccc-8ccc-000000000493'
\set org2 '9c000000-cccc-4ccc-8ccc-000000000494'
\set org3 '9c000000-cccc-4ccc-8ccc-000000000495'

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select v.id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', v.email,
       extensions.crypt('Correct-Horse-1', extensions.gen_salt('bf')), now(), '{}', now(), now()
  from (values (:'ua', 'a493@probe.test'), (:'ub', 'b493@probe.test'), (:'uc', 'c493@probe.test')) v(id, email);
update public.profiles set phone_country_iso2 = 'EG', phone_national = '1049300003', phone_e164 = '+201049300003', phone_verified_at = now()
 where user_id = :'uc';
insert into public.organizations (id, name, org_type, status, is_verified, contact_phone, created_by) values
  (:'org1'::uuid, 'Dup One',   'showroom_dealer', 'pending_verification', false, '+201049300010', :'ua'::uuid),
  (:'org2'::uuid, 'Dup Two',   'showroom_dealer', 'pending_verification', false, '+201049300011', :'ub'::uuid),
  (:'org3'::uuid, 'Dup Three', 'showroom_dealer', 'pending_verification', false, '+201049300012', :'ua'::uuid);

create function pg_temp.dups(p_org uuid) returns integer language sql as $$
  select count(*)::int from public.audit_log where action = 'phone.duplicate_confirmed' and organization_id is not distinct from p_org $$;

-- A. Surface -------------------------------------------------------------------
select ok(not has_function_privilege('authenticated', 'app.tg_confirmed_phone_duplicate()', 'execute')
      and not has_function_privilege('anon', 'app.tg_confirmed_phone_duplicate()', 'execute')
      and not has_function_privilege('service_role', 'app.tg_confirmed_phone_duplicate()', 'execute'),
  'A1 no API role can execute the trigger function');

-- B. First holder ---------------------------------------------------------------
insert into app.organization_confirmed_phones (organization_id, phone_e164, confirmed_by) values (:'org1'::uuid, '+201049300050', :'ua'::uuid);
select is(pg_temp.dups(:'org1'::uuid), 0, 'B1 the first holder of a number writes no audit row');

-- C. A second account --------------------------------------------------------------
select lives_ok(format($q$insert into app.organization_confirmed_phones (organization_id, phone_e164, confirmed_by) values (%L, '+201049300050', %L)$q$, :'org2', :'ub'),
  'C1 a second organization may confirm the same number (nothing is refused)');
select is(pg_temp.dups(:'org2'::uuid), 1, 'C2 and exactly one audit row is written for it');
select is((select metadata ->> 'phone_last4' from public.audit_log where action = 'phone.duplicate_confirmed' and organization_id = :'org2'::uuid), '0050',
  'C3 the row keeps the last four digits');
select ok(not exists (select 1 from public.audit_log where action = 'phone.duplicate_confirmed' and metadata::text like '%201049300050%'),
  'C4 the full number is not stored in the audit row');
select is((select (metadata ->> 'other_holders')::int from public.audit_log where action = 'phone.duplicate_confirmed' and organization_id = :'org2'::uuid), 1,
  'C5 it says how many other holders there are');

-- D. Same person ---------------------------------------------------------------------
insert into app.organization_confirmed_phones (organization_id, phone_e164, confirmed_by) values (:'org3'::uuid, '+201049300050', :'ua'::uuid);
select is(pg_temp.dups(:'org3'::uuid), 1, 'D1 a third account holding it is a duplicate too (ua re-using it: the other holder is org2 of ub)');
insert into app.organization_confirmed_phones (organization_id, phone_e164, confirmed_by) values (:'org1'::uuid, '+201049300060', :'ua'::uuid);
insert into app.user_confirmed_phones (user_id, phone_e164) values (:'ua'::uuid, '+201049300060');
select is((select count(*)::int from public.audit_log where action = 'phone.duplicate_confirmed' and actor_user_id = :'ua'::uuid and metadata ->> 'phone_last4' = '0060'), 0,
  'D2 the same person re-using their own number as their extra number is not a duplicate');

-- E. Sign-in number of someone else -------------------------------------------------------
insert into app.organization_confirmed_phones (organization_id, phone_e164, confirmed_by) values (:'org2'::uuid, '+201049300003', :'ub'::uuid);
select is((select count(*)::int from public.audit_log where action = 'phone.duplicate_confirmed' and organization_id = :'org2'::uuid and metadata ->> 'phone_last4' = '0003'), 1,
  'E1 confirming another person''s verified sign-in number is a duplicate');

select * from finish();
rollback;
