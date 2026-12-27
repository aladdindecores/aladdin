-- pgTAP: who delivers, and the showroom's own delivery prices (ADR-0046 stage 2; 20261227090002).
--
--   A. SHAPE     closed tables and helpers.
--   B. GRADE     exact limits.
--   C. MODE      request, review, the platform setting.
--   D. PRICES    works at once, waits, or is refused.
--   E. REVIEW    approve, stale, ask for a change, notices.
--   F. FAST      only while every showroom may offer it.
--   G. AUTHZ     another showroom, a member without the capability, an admin without the permission, own organization; audit.
--
-- Fixtures (seed-pilot): showroom A 9c000000-...001 (owner 70000001; 70000002 sales-only member), showroom B 91000005-...005 (owner 71000005),
-- 55555555 (Administrator).
create extension if not exists pgtap;

begin;
select no_plan();

update auth.users set email_confirmed_at = now()
  where id in ('70000001-0000-4000-8000-000000000001', '70000002-0000-4000-8000-000000000002', '71000005-0000-4000-8000-000000000005',
               '55555555-5555-4555-8555-555555555555');
select set_config('t.a', '9c000000-cccc-4ccc-8ccc-000000000001', true), set_config('t.b', '91000005-1111-4111-8111-000000000005', true);
select set_config('app.marketplace_seller_write', 'on', true);
insert into public.marketplace_seller_accounts (organization_id, status, approved_at)
values (current_setting('t.a')::uuid, 'approved', now()), (current_setting('t.b')::uuid, 'approved', now())
on conflict (organization_id) do update set status = 'approved', approved_at = now();
select set_config('app.marketplace_seller_write', 'off', true);
delete from public.marketplace_delivery_rates where seller_organization_id = current_setting('t.a')::uuid;
insert into public.marketplace_delivery_rates (seller_organization_id, governorate_key, area_key) values
  (current_setting('t.a')::uuid, 'cairo', null), (current_setting('t.a')::uuid, 'assiut', null);

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;
create function pg_temp.back() returns void language plpgsql as $$ begin reset role; end; $$;
create function pg_temp.owner() returns void language sql as $$ select pg_temp.act_as('70000001-0000-4000-8000-000000000001') $$;
create function pg_temp.admin() returns void language sql as $$ select pg_temp.act_as('55555555-5555-4555-8555-555555555555') $$;
create function pg_temp.self_setting(p text) returns void language sql as $$
  insert into public.marketplace_payment_settings_versions (version, settings, reason)
  select version + 1, settings || jsonb_build_object('self_delivery', p), 'test' from app.marketplace_payment_settings_current();
$$;
create function pg_temp.doc(p jsonb) returns void language sql as $$
  insert into public.marketplace_delivery_price_versions (version, settings, reason)
  select version + 1, settings || p, 'test' from app.marketplace_delivery_prices_current();
$$;
create function pg_temp.save(p_zone text, p_size text, p_speed text, p_price numeric) returns jsonb language sql as $$
  select public.marketplace_seller_zone_prices_save(current_setting('t.a')::uuid,
    jsonb_build_array(jsonb_build_object('zone', p_zone, 'size', p_size, 'speed', p_speed, 'price_egp', p_price)));
$$;
create function pg_temp.price(p_name text) returns text language sql security definer as $$
  select format('live %s pending %s asked %s', coalesce(trim_scale(live_egp)::text, '-'), coalesce(trim_scale(pending_egp)::text, '-'), change_requested)
    from public.marketplace_seller_zone_prices where seller_organization_id = current_setting('t.a')::uuid and zone || '.' || size || '.' || speed = p_name;
$$;
create function pg_temp.rev(p_name text) returns integer language sql security definer as $$
  select revision from public.marketplace_seller_zone_prices where seller_organization_id = current_setting('t.a')::uuid and zone || '.' || size || '.' || speed = p_name;
$$;
create function pg_temp.plan() returns jsonb language sql as $$ select public.marketplace_seller_delivery_plan_get(current_setting('t.a')::uuid) $$;
create function pg_temp.notes(p_key text) returns integer language sql security definer as $$
  select count(*)::int from public.notifications where event_type = p_key and recipient_user_id = '70000001-0000-4000-8000-000000000001';
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- A. SHAPE
select is((select count(*)::int from pg_class where relrowsecurity
            and oid in ('public.marketplace_seller_delivery_modes'::regclass, 'public.marketplace_seller_zone_prices'::regclass)), 2, 'RLS is on');
select ok(not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) r(role)
   cross join unnest(array['public.marketplace_seller_delivery_modes', 'public.marketplace_seller_zone_prices']) t(name)
   where has_table_privilege(r.role, t.name, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')), 'no client role touches the tables');
select ok(not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) r(role) cross join pg_proc p
   where p.pronamespace = 'app'::regnamespace and p.proname in ('marketplace_self_delivery_allowed', 'marketplace_delivery_mode', 'marketplace_price_grade',
     'marketplace_delivery_reached_zones', 'marketplace_delivery_price_name', 'marketplace_delivery_notify', 'marketplace_assert_delivery_reviewer',
     'organization_email_is_confirmed')
     and has_function_privilege(r.role, p.oid, 'EXECUTE')), 'the helpers are closed');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
     and p.proname in ('marketplace_seller_delivery_plan_get', 'marketplace_seller_self_delivery_request', 'marketplace_seller_delivery_mode_save',
       'marketplace_seller_zone_prices_save', 'admin_marketplace_showroom_delivery', 'admin_marketplace_self_delivery_review', 'admin_marketplace_zone_price_review')
     and (has_function_privilege('anon', p.oid, 'EXECUTE') or not has_function_privilege('authenticated', p.oid, 'EXECUTE'))), 'signed-in callers only');

-- B. GRADE
select is((select string_agg(app.marketplace_price_grade(p, r, 20, 50), ' ' order by n) from (values
    (1, 72, 60), (2, 73, 60), (3, 90, 60), (4, 91, 60), (5, 300, 200), (6, 301, 200), (7, 0, 0), (8, 1, 0)) x(n, p, r)),
  'fine high high held high held fine held', 'limits are exact');

-- C. MODE
select is(app.marketplace_delivery_mode(current_setting('t.a')::uuid), 'aladdin', 'a showroom starts with the Aladdin courier');
select pg_temp.owner();
select is(pg_temp.plan() - 'zones', '{"on": false, "mode": "aladdin", "effective": "aladdin", "self_delivery": "approved", "allowed": false, "request": "none",
  "review_note": null, "fast": false, "seller_offers": true, "allow_percent": 20, "approve_percent": 50}'::jsonb, 'the plan before anything is asked');
select is((select string_agg((z ->> 'zone') || ':' || (z ->> 'reached'), ' ') from jsonb_array_elements(pg_temp.plan() -> 'zones') z),
  'z1:true z2:false z3:true', 'zones the showroom''s places are in');
select throws_ok($$ select public.marketplace_seller_delivery_mode_save(current_setting('t.a')::uuid, 'self') $$, '23514', 'mp:self_delivery_not_allowed', 'self needs approval');
select throws_ok($$ select pg_temp.save('z1', 'light', 'normal', 60) $$, '23514', 'mp:self_delivery_not_allowed', 'and so do prices');
select is(public.marketplace_seller_self_delivery_request(current_setting('t.a')::uuid) ->> 'request', 'asked', 'the showroom asks');
select is(public.marketplace_seller_self_delivery_request(current_setting('t.a')::uuid) ->> 'request', 'asked', 'asking twice is one request');
select pg_temp.back();
select is((select count(*)::int from public.marketplace_seller_settings_events where kind = 'self_delivery_request' and seller_organization_id = current_setting('t.a')::uuid), 1, 'and one event');

select pg_temp.admin();
select is((select x ->> 'request' from jsonb_array_elements(public.admin_marketplace_showroom_delivery() -> 'showrooms') x where x ->> 'organization_id' = current_setting('t.a')), 'asked', 'the admin sees the request');
select lives_ok($$ select public.admin_marketplace_self_delivery_review(current_setting('t.a')::uuid, true) $$, 'an Administrator approves');
select throws_ok($$ select public.admin_marketplace_self_delivery_review(current_setting('t.a')::uuid, true) $$, '23514', 'mp:stale_review', 'approving twice is stale');
select throws_ok($$ select public.admin_marketplace_self_delivery_review(current_setting('t.b')::uuid, true) $$, '23514', 'mp:stale_review', 'nothing was asked by another showroom');
select pg_temp.back();
select is(pg_temp.notes('marketplace.delivery.self_approved'), 1, 'the showroom is told');
select is(app.marketplace_delivery_mode(current_setting('t.a')::uuid), 'aladdin', 'approval alone changes nothing');
select pg_temp.owner();
select is(public.marketplace_seller_delivery_mode_save(current_setting('t.a')::uuid, 'self') ->> 'effective', 'self', 'the showroom chooses to deliver');
select throws_ok($$ select public.marketplace_seller_delivery_mode_save(current_setting('t.a')::uuid, 'drone') $$, '22023', 'mp:delivery_mode_invalid', 'two modes only');
select pg_temp.back();

-- D. PRICES
select pg_temp.owner();
select lives_ok($$ select pg_temp.save('z1', 'light', 'normal', 72) $$, '20% above');
select is(pg_temp.price('z1.light.normal'), 'live 72 pending - asked f', 'works at once');
select lives_ok($$ select pg_temp.save('z1', 'light', 'normal', 90) $$, '50% above');
select is(pg_temp.price('z1.light.normal'), 'live 90 pending - asked f', 'works, and is listed for the admin');
select lives_ok($$ select pg_temp.save('z1', 'light', 'normal', 91) $$, 'more than 50% above');
select is(pg_temp.price('z1.light.normal'), 'live 90 pending 91 asked f', 'waits while the old price works');
select lives_ok($$ select pg_temp.save('z1', 'light', 'normal', 70) $$, 'edited down while it waits');
select is(pg_temp.price('z1.light.normal'), 'live 70 pending - asked f', 'the waiting price disappears');
select lives_ok($$ select pg_temp.save('z1', 'medium', 'normal', 400) $$, 'a first price far above');
select is(pg_temp.price('z1.medium.normal'), 'live - pending 400 asked f', 'has nothing working yet');
select lives_ok($$ select pg_temp.save('z1', 'medium', 'normal', null) $$, 'a price is removed');
select is(pg_temp.price('z1.medium.normal'), null, 'and is gone');
select throws_ok($$ select pg_temp.save('z2', 'light', 'normal', 90) $$, '23514', 'mp:zone_not_covered:z2.light.normal', 'a zone without places');
select throws_ok($$ select pg_temp.save('z1', 'light', 'normal', 60.5) $$, '22023', 'mp:zone_price_invalid:z1.light.normal', 'whole pounds only');
select throws_ok($$ select pg_temp.save('z1', 'light', 'normal', -1) $$, '22023', 'mp:zone_price_invalid:z1.light.normal', 'not below zero');
select throws_ok($$ select pg_temp.save('z9', 'light', 'normal', 1) $$, '22023', 'mp:zone_price_invalid:z9.light.normal', 'an unknown zone');
select throws_ok($$ select public.marketplace_seller_zone_prices_save(current_setting('t.a')::uuid, '[]') $$, '22023', 'mp:zone_price_invalid', 'nothing to save');
select pg_temp.back();

-- a new reference list touches no showroom price
select pg_temp.doc((select jsonb_build_object('zones', jsonb_set(settings -> 'zones', '{z1,light}', '[30, 40]')) from app.marketplace_delivery_prices_current()));
select is(pg_temp.price('z1.light.normal'), 'live 70 pending - asked f', 'a working price survives a lower reference');
select pg_temp.owner();
select lives_ok($$ select pg_temp.save('z1', 'light', 'normal', 65) $$, 'and may be lowered');
select is(pg_temp.price('z1.light.normal'), 'live 65 pending - asked f', 'without waiting');
select pg_temp.back();
select pg_temp.doc((select jsonb_build_object('zones', jsonb_set(settings -> 'zones', '{z1,light}', '[60, 110]')) from app.marketplace_delivery_prices_current()));

-- E. REVIEW
select pg_temp.owner();
select pg_temp.save('z1', 'light', 'normal', 120);
select pg_temp.back();
select set_config('t.rev', pg_temp.rev('z1.light.normal')::text, true);
select pg_temp.owner();
select pg_temp.save('z1', 'light', 'normal', 130);
select pg_temp.back();
create function pg_temp.review(p_rev integer, p_action text, p_note text default null) returns void language sql as $$
  select public.admin_marketplace_zone_price_review(current_setting('t.a')::uuid, 'z1', 'light', 'normal', p_rev, p_action, p_note);
$$;
grant execute on function pg_temp.review(integer, text, text) to authenticated;
select pg_temp.admin();
select throws_ok($$ select pg_temp.review(current_setting('t.rev')::int, 'approve') $$, '23514', 'mp:stale_review', 'the showroom changed it meanwhile');
select throws_ok($$ select pg_temp.review(null, 'approve') $$, '23514', 'mp:stale_review', 'a decision names what was seen');
select throws_ok($$ select pg_temp.review(pg_temp.rev('z1.light.normal'), 'ask_change') $$, '22023', 'a reason of 3-500 characters is required', 'asking for a change needs a note');
select lives_ok($$ select pg_temp.review(pg_temp.rev('z1.light.normal'), 'ask_change', 'Please come closer to 60') $$, 'asking for a change');
select is(pg_temp.price('z1.light.normal'), 'live 65 pending 130 asked t', 'keeps both prices');
select is((select p - 'updated_at' - 'revision' from jsonb_array_elements(public.admin_marketplace_showroom_delivery() -> 'showrooms') x, jsonb_array_elements(x -> 'prices') p
            where x ->> 'organization_id' = current_setting('t.a') and p ->> 'size' = 'light'),
  '{"zone": "z1", "size": "light", "speed": "normal", "live_egp": 65.00, "pending_egp": 130.00, "reference_egp": 60, "percent": 116.7, "status": "waiting",
    "change_requested": true, "request_note": "Please come closer to 60"}'::jsonb, 'the admin compares the waiting price');
select lives_ok($$ select pg_temp.review(pg_temp.rev('z1.light.normal'), 'approve') $$, 'approving after all');
select is(pg_temp.price('z1.light.normal'), 'live 130 pending - asked f', 'the price works now');
select throws_ok($$ select pg_temp.review(pg_temp.rev('z1.light.normal'), 'approve') $$, '23514', 'mp:stale_review', 'nothing left to approve');
select is((select p ->> 'status' from jsonb_array_elements(public.admin_marketplace_showroom_delivery() -> 'showrooms') x, jsonb_array_elements(x -> 'prices') p
            where x ->> 'organization_id' = current_setting('t.a') and p ->> 'size' = 'light'), 'accepted', 'and is not listed as an open question again');
select pg_temp.back();
select is(pg_temp.notes('marketplace.delivery.price_change_asked') || ':' || pg_temp.notes('marketplace.delivery.price_approved'), '1:1', 'the showroom is told about both');
select pg_temp.owner();
select pg_temp.save('z1', 'light', 'normal', 60);
select pg_temp.save('z1', 'light', 'normal', 130);
select is(pg_temp.price('z1.light.normal'), 'live 130 pending - asked f', 'an accepted price is not held again');
select pg_temp.back();

-- F. FAST
select pg_temp.owner();
select throws_ok($$ select pg_temp.save('z1', 'light', 'fast', 120) $$, '23514', 'mp:fast_not_offered', 'fast belongs to the Aladdin courier at first');
select pg_temp.back();
select pg_temp.doc('{"fast_by": "all"}');
select pg_temp.owner();
select pg_temp.save('z1', 'light', 'normal', 60);
select lives_ok($$ select pg_temp.save('z1', 'light', 'fast', 165) $$, 'fast, 50% above 110');
select is(pg_temp.price('z1.light.fast'), 'live 165 pending - asked f', 'works');
select pg_temp.save('z1', 'light', 'fast', 166);
select is(pg_temp.price('z1.light.fast'), 'live 165 pending 166 asked f', 'one pound more waits');
select throws_ok($$ select pg_temp.save('z1', 'light', 'fast', 59) $$, '23514', 'mp:fast_below_normal:z1.light', 'fast is never cheaper than normal');
select is(pg_temp.price('z1.light.fast'), 'live 165 pending 166 asked f', 'a refused save changes nothing');
select pg_temp.back();

-- the permission is taken away
select pg_temp.admin();
select throws_ok($$ select public.admin_marketplace_self_delivery_review(current_setting('t.a')::uuid, false) $$, '22023', 'a reason of 3-500 characters is required', 'a refusal says why');
select lives_ok($$ select public.admin_marketplace_self_delivery_review(current_setting('t.a')::uuid, false, 'Orders arrived late') $$, 'the permission is withdrawn');
select pg_temp.back();
select is(app.marketplace_delivery_mode(current_setting('t.a')::uuid), 'aladdin', 'new orders go with the Aladdin courier');
select is(pg_temp.price('z1.light.normal'), 'live 60 pending - asked f', 'the prices are kept');
select is(pg_temp.notes('marketplace.delivery.self_refused'), 1, 'and the showroom is told');
select pg_temp.self_setting('all');
select is(app.marketplace_self_delivery_allowed(current_setting('t.a')::uuid), false, '"all" does not include a refused showroom');
select is(app.marketplace_self_delivery_allowed(current_setting('t.b')::uuid), true, 'and needs no request from the others');
select pg_temp.owner();
select is(public.marketplace_seller_self_delivery_request(current_setting('t.a')::uuid) - 'zones' @> '{"request": "asked", "allowed": false, "effective": "aladdin"}', true,
  'asking again does not undo the refusal: an admin decides');
select pg_temp.back();
update public.marketplace_seller_delivery_modes set request = 'approved' where seller_organization_id = current_setting('t.a')::uuid;
select is(app.marketplace_delivery_mode(current_setting('t.a')::uuid), 'self', 'approved again');
select pg_temp.self_setting('none');
select is(app.marketplace_delivery_mode(current_setting('t.a')::uuid), 'aladdin', '"none" stops it for everyone');
select pg_temp.owner();
select throws_ok($$ select public.marketplace_seller_self_delivery_request(current_setting('t.a')::uuid) $$, '23514', 'mp:self_delivery_not_allowed', 'and nobody can ask');
select pg_temp.back();

-- The admin sees whether the business e-mail was proved: it is the confirmed sign-in or contact e-mail of someone who manages the showroom.
create function pg_temp.mail(p_email text) returns text language plpgsql security definer as $$
begin
  update public.organizations set contact_email = p_email where id = current_setting('t.a')::uuid;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', '55555555-5555-4555-8555-555555555555', 'role', 'authenticated')::text, true);
  return (select x ->> 'email_confirmed' from jsonb_array_elements(public.admin_marketplace_showroom_delivery() -> 'showrooms') x
           where x ->> 'organization_id' = current_setting('t.a'));
end;
$$;
select set_config('t.mail', (select email from auth.users where id = '70000001-0000-4000-8000-000000000001'), true);
select is(pg_temp.mail(upper(current_setting('t.mail'))), 'true', 'the owner''s confirmed sign-in e-mail is confirmed, whatever its case');
select is(pg_temp.mail('sales@business.example.test'), 'false', 'an e-mail nobody proved is not');
select is(pg_temp.mail((select email from auth.users where id = '70000002-0000-4000-8000-000000000002')), 'false', 'nor one of a member who does not manage the showroom');
select is(pg_temp.mail(null), 'false', 'nor a missing one');
insert into app.contact_emails (user_id, email, status, verified_at, verified_via)
values ('70000001-0000-4000-8000-000000000001', 'sales@business.example.test', 'verified', now(), 'email_link');
select is(pg_temp.mail('sales@business.example.test'), 'true', 'the owner''s contact e-mail counts once its link was confirmed');
update auth.users set email_confirmed_at = null where id = '70000001-0000-4000-8000-000000000001';
select is(pg_temp.mail(current_setting('t.mail')), 'false', 'a sign-in e-mail that was never confirmed does not count');
update auth.users set email_confirmed_at = now() where id = '70000001-0000-4000-8000-000000000001';

-- G. AUTHZ
select pg_temp.self_setting('all');
select pg_temp.act_as('71000005-0000-4000-8000-000000000005');
select throws_ok($$ select pg_temp.plan() $$, '42501', 'mp:not_found', 'another showroom does not read the plan');
select throws_ok($$ select pg_temp.save('z1', 'light', 'normal', 1) $$, '42501', 'mp:not_permitted', 'nor write prices');
select throws_ok($$ select public.admin_marketplace_showroom_delivery() $$, '42501', null, 'nor see the admin list');
select throws_ok($$ select public.admin_marketplace_self_delivery_review(current_setting('t.b')::uuid, true) $$, '42501', null, 'nor review itself');
select pg_temp.back();
select pg_temp.act_as('70000002-0000-4000-8000-000000000002');
select throws_ok($$ select pg_temp.save('z1', 'light', 'normal', 1) $$, '42501', 'mp:not_permitted', 'a sales member does not write prices');
select throws_ok($$ select public.marketplace_seller_delivery_mode_save(current_setting('t.a')::uuid, 'aladdin') $$, '42501', 'mp:not_permitted', 'nor choose who delivers');
select pg_temp.back();
insert into public.memberships (user_id, organization_id, status, accepted_at) values ('55555555-5555-4555-8555-555555555555', current_setting('t.a')::uuid, 'active', now());
select pg_temp.admin();
select throws_ok($$ select public.admin_marketplace_self_delivery_review(current_setting('t.a')::uuid, false, 'my own') $$, '42501', 'you cannot review your own organization', 'an admin does not review their own showroom');
select pg_temp.back();
select is((select string_agg(distinct kind, ' ' order by kind) from public.marketplace_seller_settings_events
            where seller_organization_id = current_setting('t.a')::uuid and actor_id is not null and kind ~ 'self|mode|zone'),
  'delivery_mode self_delivery_request self_delivery_review zone_price_review zone_prices', 'every write is recorded with its actor');

select * from finish();
rollback;
