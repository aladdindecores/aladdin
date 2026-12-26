-- pgTAP: Marketplace payment settings (ADR-0046; 20261225090001_marketplace_payments_foundation.sql).
--
--   A. SHAPE     version 1 is seeded; the table and the helpers are closed; the two permissions.
--   B. ACCESS    a non-admin reads and writes nothing; an Administrator reads only; Super Admin writes.
--   C. SAVE      the next version, what changed, a stale save, an equal save, a missing reason, append-only.
--   D. DOCUMENT  every key is required and limited; an unknown key is refused.
--
-- Fixtures (seed): 55555555 (Administrator), 11111111 (made Super Admin HERE), 70000001 (not an admin).
create extension if not exists pgtap;

begin;
select plan(41);

update auth.users set email_confirmed_at = now()
  where id in ('11111111-1111-4111-8111-111111111111', '55555555-5555-4555-8555-555555555555', '70000001-0000-4000-8000-000000000001');
insert into public.admin_role_assignments (user_id, role_id, scope_type, assigned_by)
select '11111111-1111-4111-8111-111111111111', r.id, 'platform', '55555555-5555-4555-8555-555555555555'
from public.admin_roles r where r.key = 'super_admin';

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;
create function pg_temp.back() returns void language plpgsql as $$
begin
  reset role;
end;
$$;

select set_config('t.s', (select settings::text from public.marketplace_payment_settings_versions where version = 1), true);

-- A. SHAPE
select is((select version from app.marketplace_payment_settings_current()), 1, 'version 1 is seeded');
select is((select settings ->> 'commission_percent' from app.marketplace_payment_settings_current()), '5', 'commission starts at 5');
select is((select count(*)::int from app.marketplace_payment_settings_current() c, jsonb_object_keys(c.settings)), 19, 'nineteen settings');
select ok(not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) r(role)
   where has_table_privilege(r.role, 'public.marketplace_payment_settings_versions', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')), 'no client role touches the table');
select is((select relrowsecurity from pg_class where oid = 'public.marketplace_payment_settings_versions'::regclass), true, 'RLS is on');
select ok(not has_function_privilege('anon', 'public.admin_marketplace_payment_settings()', 'EXECUTE')
      and not has_function_privilege('anon', 'public.admin_marketplace_payment_settings_save(jsonb,integer,text)', 'EXECUTE'), 'anon executes no admin function');
select ok(not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) r(role)
   where has_function_privilege(r.role, 'app.marketplace_payment_settings_check(jsonb)', 'EXECUTE')
      or has_function_privilege(r.role, 'app.marketplace_payment_settings_current()', 'EXECUTE')), 'the helpers are closed');
select is((select array_agg(r.key order by r.key) from public.admin_role_permissions rp join public.admin_roles r on r.id = rp.role_id
            where rp.permission_key = 'marketplace_payments.view'), array['administrator', 'super_admin'], 'view: Administrator and Super Admin');
select is((select array_agg(r.key order by r.key) from public.admin_role_permissions rp join public.admin_roles r on r.id = rp.role_id
            where rp.permission_key = 'marketplace_payments.manage'), array['super_admin'], 'manage: Super Admin only');

-- B. ACCESS
select pg_temp.act_as('70000001-0000-4000-8000-000000000001');
select throws_ok($$ select public.admin_marketplace_payment_settings() $$, '42501', null, 'a non-admin cannot read');
select throws_ok($$ select public.admin_marketplace_payment_settings_save(current_setting('t.s')::jsonb || '{"commission_percent":6}', 1, 'not mine') $$, '42501', null, 'a non-admin cannot save');
select pg_temp.back();
select pg_temp.act_as('55555555-5555-4555-8555-555555555555');
select is(public.admin_marketplace_payment_settings() -> 'version', '1'::jsonb, 'an Administrator reads');
select throws_ok($$ select public.admin_marketplace_payment_settings_save(current_setting('t.s')::jsonb || '{"commission_percent":6}', 1, 'not mine') $$, '42501', null, 'an Administrator cannot save');
select pg_temp.back();

-- C. SAVE
select pg_temp.act_as('11111111-1111-4111-8111-111111111111');
select is(public.admin_marketplace_payment_settings() #> '{history,0,changes}', '[]'::jsonb, 'the first version changed nothing');
select throws_ok($$ select public.admin_marketplace_payment_settings_save(current_setting('t.s')::jsonb || '{"commission_percent":7.5}', 1, '  ') $$, '22023', 'a reason of 3-500 characters is required', 'a reason is required');
select is(public.admin_marketplace_payment_settings_save(current_setting('t.s')::jsonb || '{"commission_percent":7.5}', 1, 'the accountant asked'), 2, 'a save is the next version');
select is(public.admin_marketplace_payment_settings() #> '{settings,commission_percent}', '7.5'::jsonb, 'the new value is in force');
select is(public.admin_marketplace_payment_settings() #> '{history,0,changes}', '[{"key":"commission_percent","from":5,"to":7.5}]'::jsonb, 'history names what changed');
select is(public.admin_marketplace_payment_settings() #>> '{history,0,reason}', 'the accountant asked', 'history keeps the reason');
select throws_ok($$ select public.admin_marketplace_payment_settings_save(current_setting('t.s')::jsonb, 1, 'an old page') $$, '22023', 'stale settings', 'a stale save is refused');
select throws_ok($$ select public.admin_marketplace_payment_settings_save(current_setting('t.s')::jsonb, null, 'no version') $$, '22023', 'stale settings', 'a save without a version is refused');
select throws_ok($$ select public.admin_marketplace_payment_settings_save((public.admin_marketplace_payment_settings() -> 'settings'), 2, 'nothing new') $$, '22023', 'no changes', 'an equal save is refused');
select pg_temp.back();
select is((select created_by from app.marketplace_payment_settings_current()), '11111111-1111-4111-8111-111111111111'::uuid, 'the version names who saved it');
select throws_ok($$ update public.marketplace_payment_settings_versions set reason = 'other' $$, '23514', null, 'a version is never edited');
select throws_ok($$ delete from public.marketplace_payment_settings_versions $$, '23514', null, 'a version is never deleted');

-- D. DOCUMENT
create function pg_temp.refused(p_patch jsonb, p_key text) returns text language sql as $$
  select throws_ok(format('select app.marketplace_payment_settings_check(%L::jsonb)', current_setting('t.s')::jsonb || p_patch),
                   '22023', 'invalid payment settings: ' || p_key, 'refused: ' || p_patch::text);
$$;
select lives_ok($$ select app.marketplace_payment_settings_check(current_setting('t.s')::jsonb || '{"commission_percent":50,"hold_days":0,"refused_cash_limit":0,"deposit_percent":90}') $$, 'the limits themselves are allowed');
select pg_temp.refused('{"commission_percent":50.01}', 'commission_percent');
select pg_temp.refused('{"commission_percent":-1}', 'commission_percent');
select pg_temp.refused('{"commission_percent":1.234}', 'commission_percent');
select pg_temp.refused('{"commission_percent":"5"}', 'commission_percent');
select pg_temp.refused('{"commission_percent":null}', 'commission_percent');
select pg_temp.refused('{"hold_days":1.5}', 'hold_days');
select pg_temp.refused('{"deposit_percent":4}', 'deposit_percent');
select pg_temp.refused('{"cash_refund_days":0}', 'cash_refund_days');
select pg_temp.refused('{"payout_cycle":"hourly"}', 'payout_cycle');
select pg_temp.refused('{"auto_deduct":"yes"}', 'auto_deduct');
select pg_temp.refused('{"defect_bearer":"buyer"}', 'defect_bearer');
select pg_temp.refused('{"free_shipping":true}', 'free_shipping');
select throws_ok($$ select app.marketplace_payment_settings_check(current_setting('t.s')::jsonb - 'damage_bearer') $$, '22023', 'invalid payment settings: damage_bearer', 'a missing key is refused');
select throws_ok($$ select app.marketplace_payment_settings_check('[]') $$, '22023', 'invalid payment settings: document', 'an array is refused');
select throws_ok($$ select app.marketplace_payment_settings_check(null) $$, '22023', 'invalid payment settings: document', 'nothing is refused');

select * from finish();
rollback;
