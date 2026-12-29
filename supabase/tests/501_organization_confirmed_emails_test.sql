-- pgTAP: a business confirms its e-mail through a link (20261228100000, 20261229090001).
--
--   A. SHAPE     closed tables; who may call what.
--   B. START     the organization's own address, limits, who may ask.
--   C. LINK      opening writes nothing; once; expiry; a changed address; another person.
--   D. RESULT    what the settings page and the admin see.
--
-- Fixtures (seed-pilot): showroom A 9c000000-...001 (owner 70000001; 70000002 sales-only member), 71000005 owns another showroom.
create extension if not exists pgtap;

begin;
select no_plan();

select set_config('t.a', '9c000000-cccc-4ccc-8ccc-000000000001', true), set_config('t.owner', '70000001-0000-4000-8000-000000000001', true),
       set_config('t.sales', '70000002-0000-4000-8000-000000000002', true), set_config('t.other', '71000005-0000-4000-8000-000000000005', true);
create function pg_temp.mail(p text) returns void language sql as $$ update public.organizations set contact_email = p where id = current_setting('t.a')::uuid $$;
create function pg_temp.token(n integer) returns bytea language sql as $$ select decode(repeat(lpad(to_hex(n), 2, '0'), 32), 'hex') $$;
create function pg_temp.start(p_user text, n integer) returns text language sql as $$
  select concat_ws(' ', r ->> 'status', r ->> 'email') from (select public.organization_email_link_start(p_user::uuid, current_setting('t.a')::uuid, pg_temp.token(n)) as r) x;
$$;
create function pg_temp.peek(p_user text, n integer) returns text language sql as $$
  select concat_ws(' ', r ->> 'state', r ->> 'email') from (select public.organization_email_link_peek(p_user::uuid, pg_temp.token(n)) as r) x;
$$;
create function pg_temp.press(p_user text, n integer) returns text language sql as $$ select public.organization_email_link_confirm(p_user::uuid, pg_temp.token(n)) $$;
create function pg_temp.proved(p text) returns boolean language sql as $$ select app.organization_email_is_confirmed(current_setting('t.a')::uuid, p) $$;
-- as if every link so far was sent this long ago
create function pg_temp.later(p interval) returns void language sql as $$ update app.organization_email_links set created_at = created_at - p, expires_at = expires_at - p $$;

-- A. SHAPE
select ok(not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) r(role)
   cross join unnest(array['app.organization_confirmed_emails', 'app.organization_email_links']) t(name)
   where has_table_privilege(r.role, t.name, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')), 'no client role touches the tables');
select is((select count(*)::int from pg_class where relrowsecurity and oid in ('app.organization_confirmed_emails'::regclass, 'app.organization_email_links'::regclass)), 2, 'RLS is on');
select is((select string_agg(r.role || ' ' || p.proname, ', ' order by p.proname, r.role) from unnest(array['anon', 'authenticated', 'service_role']) r(role) cross join pg_proc p
   where p.proname in ('user_holds_org_manage', 'organization_email_is_confirmed', 'organization_email_confirmed', 'organization_email_link_start', 'organization_email_link_peek', 'organization_email_link_confirm', 'organization_email_link_cancel')
     and has_function_privilege(r.role, p.oid, 'EXECUTE')),
  'authenticated organization_email_confirmed, service_role organization_email_link_cancel, service_role organization_email_link_confirm, service_role organization_email_link_peek, service_role organization_email_link_start',
  'links only through the server; the page may ask one question');

-- B. START
select pg_temp.mail(' Sales@Business.Example.test ');
select throws_ok($$ select pg_temp.start(current_setting('t.sales'), 1) $$, '42501', null, 'a member who does not manage the business cannot ask');
select throws_ok($$ select pg_temp.start(current_setting('t.other'), 1) $$, '42501', null, 'nor someone from another business');
select is(pg_temp.start(current_setting('t.owner'), 1), 'sent sales@business.example.test', 'the owner can, for the address on the business');
select is(pg_temp.start(current_setting('t.owner'), 2), 'limited', 'not twice in a minute');
select ok(not public.organization_email_link_cancel(current_setting('t.other')::uuid, pg_temp.token(1)), 'nobody cancels the link of another person');
select ok(public.organization_email_link_cancel(current_setting('t.owner')::uuid, pg_temp.token(1)), 'a link whose message was not sent is forgotten');
select is(pg_temp.peek(current_setting('t.owner'), 1), 'invalid', 'it opens nothing');
select is(pg_temp.start(current_setting('t.owner'), 1), 'sent sales@business.example.test', 'and does not count: the next one is sent at once');
select pg_temp.later('61 seconds');
select is(pg_temp.start(current_setting('t.owner'), 2), 'sent sales@business.example.test', 'again after a minute');
select is(pg_temp.peek(current_setting('t.owner'), 1), 'expired sales@business.example.test', 'and the first link ends');
select pg_temp.later('61 seconds');
select is(pg_temp.start(current_setting('t.owner'), 3), 'sent sales@business.example.test', 'a third');
select pg_temp.later('61 seconds');
select is(pg_temp.start(current_setting('t.owner'), 4), 'limited', 'three an hour at most');
update app.organization_email_links set requested_by = current_setting('t.other')::uuid;
select is(pg_temp.start(current_setting('t.owner'), 4), 'limited', 'also when other people asked for the same address');
select pg_temp.later('1 hour');
select pg_temp.mail(null);
select is(pg_temp.start(current_setting('t.owner'), 4), 'no_email', 'nothing to confirm without an address');
select pg_temp.mail('sales@business.example.test');

-- C. LINK
select is(pg_temp.start(current_setting('t.owner'), 5), 'sent sales@business.example.test', 'a fresh link');
select is(pg_temp.peek(current_setting('t.owner'), 5), 'valid sales@business.example.test', 'opening it shows the address');
select ok(not pg_temp.proved('sales@business.example.test'), 'and confirms nothing');
select is(pg_temp.peek(current_setting('t.sales'), 5) || ' ' || pg_temp.press(current_setting('t.sales'), 5), 'invalid invalid', 'worth nothing to a member who does not manage the business');
select is(pg_temp.peek(current_setting('t.other'), 5) || ' ' || pg_temp.press(current_setting('t.other'), 5), 'invalid invalid', 'nor to another business');
select is(pg_temp.press(current_setting('t.owner'), 9), 'invalid', 'an unknown link');
select pg_temp.mail('new@business.example.test');
select is(pg_temp.peek(current_setting('t.owner'), 5) || ' ' || pg_temp.press(current_setting('t.owner'), 5), 'invalid invalid', 'the address changed after it was sent');
select pg_temp.mail('sales@business.example.test');
select pg_temp.later('31 minutes');
select is(pg_temp.press(current_setting('t.owner'), 5), 'expired', 'after half an hour');
select ok(not pg_temp.proved('sales@business.example.test'), 'still not confirmed');
select is(pg_temp.start(current_setting('t.owner'), 6), 'sent sales@business.example.test', 'another link');
select is(pg_temp.press(current_setting('t.owner'), 6), 'confirmed', 'pressing Confirm confirms it');
select is(pg_temp.press(current_setting('t.owner'), 6), 'invalid', 'once');
select ok(not public.organization_email_link_cancel(current_setting('t.owner')::uuid, pg_temp.token(6)), 'a used link stays');

-- D. RESULT
select ok(pg_temp.proved('SALES@business.example.test'), 'confirmed, whatever its case');
select is(pg_temp.start(current_setting('t.owner'), 7), 'confirmed', 'nothing more is sent');
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.owner'), 'role', 'authenticated')::text, true);
select ok(public.organization_email_confirmed(current_setting('t.a')::uuid), 'the settings page is told');
select pg_temp.mail('new@business.example.test');
select ok(not public.organization_email_confirmed(current_setting('t.a')::uuid), 'a new address starts unconfirmed');
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.sales'), 'role', 'authenticated')::text, true);
select throws_ok($$ select public.organization_email_confirmed(current_setting('t.a')::uuid) $$, '42501', null, 'only for those who manage the business');
select is((select count(*)::int from public.audit_log where action = 'organization.email_confirmed' and organization_id = current_setting('t.a')::uuid), 1, 'one audit row for the confirmation');
select is((select contact_email from public.organizations where id = current_setting('t.a')::uuid), 'new@business.example.test', 'the address itself is never written here');

select * from finish();
rollback;
