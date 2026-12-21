-- pgTAP: a personal account confirms another recipient number (20261221090003).
create extension if not exists pgtap;

begin;
select plan(13);

\set u1 '49000000-0000-4000-8000-000000000001'
\set u2 '49000000-0000-4000-8000-000000000002'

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
  select encode(extensions.hmac(convert_to('otp1|' || p_ch || '|' || p_user || '|extra_proof|' || p_code, 'utf8'), convert_to('test-key', 'utf8'), 'sha256'), 'hex') $$;
create function pg_temp.ip() returns text language sql as $$ select encode(extensions.digest('ip490', 'sha256'), 'hex') $$;
create function pg_temp.start(p_user uuid, p_phone text, p_ch uuid, p_code text) returns text language sql as $$
  select pg_temp.call_role('service_role', format('public.phone_verification_start_extra(%L,%L,%L,%L,%L,%L)',
    p_user, p_phone, p_ch, 'k1', pg_temp.mac(p_ch, p_user, p_code), pg_temp.ip())) ->> 'status' $$;
create function pg_temp.verify(p_user uuid, p_ch uuid, p_code text) returns text language sql as $$
  select pg_temp.call_role('service_role', format('public.phone_verification_verify_extra(%L,%L,%L::jsonb,%L)',
    p_user, p_ch, json_build_object('k1', pg_temp.mac(p_ch, p_user, p_code))::text, pg_temp.ip())) ->> 'status' $$;
create function pg_temp.ok(p_user uuid, p_phone text) returns boolean language sql as $$ select app.marketplace_buyer_phone_is_verified(p_user, p_phone) $$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select v.id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', v.email,
       extensions.crypt('Correct-Horse-1', extensions.gen_salt('bf')), now(), '{}', now(), now()
  from (values (:'u1', 'p490a@probe.test'), (:'u2', 'p490b@probe.test')) v(id, email);
update public.profiles set phone_country_iso2 = 'EG', phone_national = '1049000001', phone_e164 = '+201049000001' where user_id = :'u1';

select is(pg_temp.call_role('anon', format('public.phone_verification_start_extra(%L,%L,%L,%L,%L,%L)', :'u1', '+201049000009',
  gen_random_uuid(), 'k1', repeat('a', 64), repeat('b', 64))) ->> 'sqlstate', '42501', '1 anon cannot start');
select is(pg_temp.start(:'u1', '+201049000009', '490a0000-0000-4000-8000-000000000001', '111111'), 'unavailable', '2 disabled: unavailable');
update app.phone_verification_config set enabled = true;
select is(pg_temp.ok(:'u1', '+201049000009'), false, '3 another number starts unconfirmed');
select is(pg_temp.call_role('service_role', format('public.phone_verification_start_extra(%L,%L,%L,%L,%L,%L)', :'u1', '+201049000009',
  '490a0000-0000-4000-8000-000000000002', 'k1', pg_temp.mac('490a0000-0000-4000-8000-000000000002', :'u1', '222222'), pg_temp.ip())) ->> 'phone_e164',
  '+201049000009', '4 the code goes to the requested number');
select is(pg_temp.verify(:'u1', '490a0000-0000-4000-8000-000000000002', '000000'), 'invalid', '5 a wrong code is invalid');
select is(pg_temp.verify(:'u1', '490a0000-0000-4000-8000-000000000002', '222222'), 'verified', '6 the right code verifies');
select is(pg_temp.ok(:'u1', '+201049000009'), true, '7 the number counts for that person');
select is(pg_temp.ok(:'u2', '+201049000009'), false, '8 and for nobody else');
select is(pg_temp.verify(:'u1', '490a0000-0000-4000-8000-000000000002', '222222'), 'invalid', '9 a code works once');
select is((select phone_e164 || '/' || coalesce(phone_verified_at::text, 'none') from public.profiles where user_id = :'u1'), '+201049000001/none',
  '10 the sign-in number and its verification are untouched');
-- a recipient on a personal address passes checkout rules only when confirmed
select is(pg_temp.ok(:'u1', '+201049000010'), false, '11 an edited recipient number is unconfirmed');
update public.profiles set phone_verified_at = now() where user_id = :'u1';
select is(pg_temp.ok(:'u1', '+201049000001'), true, '12 the verified sign-in number still counts');
update app.phone_verification_challenges set created_at = created_at - interval '2 minutes', expires_at = expires_at - interval '2 minutes' where user_id = :'u1';
select is(pg_temp.start(:'u1', '+201049000009', '490a0000-0000-4000-8000-000000000003', '333333'), 'already_verified', '13 a confirmed number asks for no code');

select * from finish();
rollback;
