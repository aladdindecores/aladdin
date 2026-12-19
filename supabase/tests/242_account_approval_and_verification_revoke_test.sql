-- pgTAP: account approval and verification are two separate facts (20261218120001_account_approval_and_verification_revoke.sql).
--   approval     -> appears in the public directory        (person: profiles.public_profile_status, organization: is_verified)
--   verification -> only the "verified" badge, never hides (person: approved professional verification)
-- Covers: authority, approve / revoke approval with audit + notification, badge revoke keeps the profile listed, automatic
-- withdrawal when the profile completion is below 100%, organization approval, grants. Fixtures live inside this transaction.
create extension if not exists pgtap;

begin;
select plan(31);

create function pg_temp.q(p_user uuid, p_sql text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claims', case when p_user is null then '' else json_build_object('sub', p_user, 'role', 'authenticated')::text end, true);
  execute 'set local role authenticated';
  execute 'select (' || p_sql || ')::text' into r;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return r;
exception when others then
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return 'ERR:' || sqlstate;
end;
$$;

-- adm Administrator | c1 craftsman | c2 craftsman (ordinary caller) | k1 end consumer | o1 owner of a supplier organization
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, email_confirmed_at, created_at, updated_at)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email,
       '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now(), now()
from (values
  ('24200000-0000-4000-8000-0000000000a1', 'ar-adm@example.test'),
  ('24200000-0000-4000-8000-0000000000b1', 'ar-c1@example.test'),
  ('24200000-0000-4000-8000-0000000000b2', 'ar-c2@example.test'),
  ('24200000-0000-4000-8000-0000000000b3', 'ar-k1@example.test'),
  ('24200000-0000-4000-8000-0000000000d1', 'ar-o1@example.test'),
  ('24200000-0000-4000-8000-0000000000a2', 'ar-adm2@example.test')) v(id, email);

insert into public.platform_role_grants (user_id, role, granted_by)
values ('24200000-0000-4000-8000-0000000000a1', 'administrator', '24200000-0000-4000-8000-0000000000a1'),
       ('24200000-0000-4000-8000-0000000000a2', 'administrator', '24200000-0000-4000-8000-0000000000a1');

update public.users set primary_account_type = 'installer_technician'
 where id in ('24200000-0000-4000-8000-0000000000b1', '24200000-0000-4000-8000-0000000000b2');
update public.users set status = 'active' where id in ('24200000-0000-4000-8000-0000000000b1', '24200000-0000-4000-8000-0000000000b2');
update public.users set primary_account_type = 'end_consumer' where id = '24200000-0000-4000-8000-0000000000b3';

do $$
declare v_o1 uuid; v_o2 uuid;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '24200000-0000-4000-8000-0000000000d1', 'role', 'authenticated')::text, true);
  v_o1 := app.organization_create_owned('AR Supplier One', 'supplier', 'en', 'Main', 'AR Supplier One LLC', 'cairo', 'al-marj', null);
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '24200000-0000-4000-8000-0000000000a2', 'role', 'authenticated')::text, true);
  v_o2 := app.organization_create_owned('AR Admin Own Org', 'supplier', 'en', 'Main', 'AR Admin Own Org LLC', 'cairo', 'al-marj', null);
  perform set_config('request.jwt.claims', '', true);
  create temp table t_org on commit drop as select v_o1 o1, v_o2 o2;
  grant select on t_org to authenticated;
end $$;

create temp table t_p on commit drop as
  select id from public.profiles where user_id = '24200000-0000-4000-8000-0000000000b1';

-- A. authority and validation
select is(pg_temp.q('24200000-0000-4000-8000-0000000000b2', $$public.admin_account_approval_set('24200000-0000-4000-8000-0000000000b1', true, null)$$), 'ERR:42501', 'an ordinary account cannot approve');
select is(pg_temp.q('24200000-0000-4000-8000-0000000000a1', $$public.admin_account_approval_set('24200000-0000-4000-8000-0000000000b3', true, null)$$), 'ERR:22023', 'only a professional account can be approved');

-- B. approve / revoke approval
select is((pg_temp.q('24200000-0000-4000-8000-0000000000a1', $$public.admin_account_approval_set('24200000-0000-4000-8000-0000000000b1', true, null)$$)::jsonb ->> 'changed'), 'true', 'approving changes the account');
select is((select public_profile_status::text from public.profiles where user_id = '24200000-0000-4000-8000-0000000000b1'), 'listed', 'approval lists the profile');
select is((select count(*)::int from app._profile_public_directory() d join t_p on t_p.id = d.id), 1, 'an approved, active professional is in the directory');
select is((select count(*)::int from public.notifications where recipient_user_id = '24200000-0000-4000-8000-0000000000b1' and event_type = 'account.approved'), 1, 'the owner is told');
select is((select count(*)::int from public.audit_log where action = 'account.approved' and actor_user_id = '24200000-0000-4000-8000-0000000000a1'), 1, 'the approval is audited');
select is((pg_temp.q('24200000-0000-4000-8000-0000000000a1', $$public.admin_account_approval_set('24200000-0000-4000-8000-0000000000b1', true, null)$$)::jsonb ->> 'changed'), 'false', 'approving twice changes nothing');
select is((pg_temp.q('24200000-0000-4000-8000-0000000000a1', $$public.admin_account_approval_set('24200000-0000-4000-8000-0000000000b1', false, 'incomplete documents')$$)::jsonb ->> 'changed'), 'true', 'revoking the approval changes the account');
select is((select count(*)::int from app._profile_public_directory() d join t_p on t_p.id = d.id), 0, 'a revoked account is out of the directory');
select ok((select content -> 'ar' ->> 'body' from public.notifications where recipient_user_id = '24200000-0000-4000-8000-0000000000b1' and event_type = 'account.approval_revoked') like '%incomplete documents%', 'the revocation notice carries the reason');

-- C. verification is only the badge
select pg_temp.q('24200000-0000-4000-8000-0000000000a1', $$public.admin_account_approval_set('24200000-0000-4000-8000-0000000000b1', true, null)$$);
insert into public.verifications (subject_type, user_id, verification_type, requested_account_type, status, submitted_at, decided_at, applied_at)
values ('user', '24200000-0000-4000-8000-0000000000b1', 'professional', 'installer_technician', 'approved', now(), now(), now());
select is((select count(*)::int from app._profile_verified_ids() v join t_p on t_p.id = v.id), 1, 'an approved verification gives the badge');
create temp table t_rev on commit drop as select pg_temp.q('24200000-0000-4000-8000-0000000000a1', $$public.admin_verification_revoke('24200000-0000-4000-8000-0000000000b1', null)$$) r;
select is((select r::jsonb from t_rev), ('{"revoked": true, "changed": true, "verification_id": "' || (select id from public.verifications where user_id = '24200000-0000-4000-8000-0000000000b1' and status = 'revoked') || '"}')::jsonb, 'the badge can be taken back');
select is((select count(*)::int from app._profile_verified_ids() v join t_p on t_p.id = v.id)
        + (select count(*)::int from app._profile_public_directory() d join t_p on t_p.id = d.id) * 10, 10, 'no badge, but the profile is still in the directory');
select is((select count(*)::int from public.notifications where recipient_user_id = '24200000-0000-4000-8000-0000000000b1' and event_type = 'verification.revoked'), 1, 'the owner is told about the badge');
select is((pg_temp.q('24200000-0000-4000-8000-0000000000a1', $$public.admin_verification_revoke('24200000-0000-4000-8000-0000000000b1', null)$$)::jsonb ->> 'revoked'), 'false', 'nothing left to revoke');

-- D. automatic withdrawal below 100%
insert into public.verifications (subject_type, user_id, verification_type, requested_account_type, status, submitted_at, decided_at, applied_at)
values ('user', '24200000-0000-4000-8000-0000000000b1', 'professional', 'installer_technician', 'approved', now(), now(), now());
select is((pg_temp.q('24200000-0000-4000-8000-0000000000b1', $$public.craftsman_profile_verification_submit(false)$$)::jsonb ->> 'verification_revoked'), 'true', 'an incomplete profile loses the badge');
select is((select count(*)::int from public.audit_log where action = 'verification.auto_revoked'), 1, 'the automatic withdrawal is audited');
select is((select count(*)::int from public.verifications where user_id = '24200000-0000-4000-8000-0000000000b1' and status = 'approved'), 0, 'no approved verification remains');

-- E. organizations
select is(pg_temp.q('24200000-0000-4000-8000-0000000000a1', $$public.admin_organization_approval_set((select o1 from t_org), true, null)$$), 'ERR:22023', 'an organization that is not active cannot be approved here');
update public.organizations set status = 'active', is_verified = true where id = (select o1 from t_org);
select is((pg_temp.q('24200000-0000-4000-8000-0000000000a1', $$public.admin_organization_approval_set((select o1 from t_org), false, 'closed')$$)::jsonb ->> 'changed'), 'true', 'an organization approval can be revoked');
select is((select is_verified::text from public.organizations where id = (select o1 from t_org)), 'false', 'the organization is hidden from the directory');
select is((pg_temp.q('24200000-0000-4000-8000-0000000000a1', $$public.admin_organization_verification_revoke((select o1 from t_org), null)$$)::jsonb ->> 'revoked'), 'false', 'an organization without a badge has nothing to revoke');

-- E2. an Administrator is never the reviewer of an organization they belong to
select is(pg_temp.q('24200000-0000-4000-8000-0000000000a2', $$public.admin_organization_approval_set((select o2 from t_org), true, null)$$), 'ERR:42501', 'an Administrator cannot approve or revoke the approval of their own organization');
select is(pg_temp.q('24200000-0000-4000-8000-0000000000a2', $$public.admin_organization_verification_revoke((select o2 from t_org), null)$$), 'ERR:42501', 'an Administrator cannot revoke the badge of their own organization');

-- F. the read for the Admin screens
select is(pg_temp.q('24200000-0000-4000-8000-0000000000b2', $$public.admin_subject_review_state('user', '24200000-0000-4000-8000-0000000000b1')$$), 'ERR:42501', 'an ordinary account cannot read the review state');
select is((pg_temp.q('24200000-0000-4000-8000-0000000000a1', $$public.admin_subject_review_state('user', '24200000-0000-4000-8000-0000000000b1')$$)::jsonb ->> 'approved'), 'true', 'the review state says approved');

-- F2. region of approved organizations, and a revoked verification is never read as verified
select is(app.admin_user_verification_state(true, 'revoked'::public.verification_status), 'unverified', 'a revoked verification reads as unverified even with the users.is_verified fallback');
select is(app.admin_user_verification_state(true, 'approved'::public.verification_status), 'verified', 'an approved verification still reads as verified');
select ok(has_table_privilege('anon', 'public.organization_public_location', 'select') and not has_table_privilege('anon', 'public.organizations', 'select'), 'the region view is public, the base table is not');

-- G. grants
select ok(not has_function_privilege('anon', 'public.admin_account_approval_set(uuid,boolean,text)', 'execute')
      and has_function_privilege('authenticated', 'public.admin_account_approval_set(uuid,boolean,text)', 'execute'), 'only signed-in callers can execute the admin RPCs');

select * from finish();
rollback;
