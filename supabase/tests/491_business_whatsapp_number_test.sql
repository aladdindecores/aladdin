-- pgTAP: the WhatsApp number a buyer is sent to is a confirmed number (20261221090004).
-- Seller fixture as in test 300/489 (showroom A of seed-pilot): one published product, a business number and an optional WhatsApp number.
create extension if not exists pgtap;

begin;
select plan(8);

update auth.users set email_confirmed_at = now() where email_confirmed_at is null;
select set_config('t.a', '9c000000-cccc-4ccc-8ccc-000000000001', true);
select set_config('t.seller', '70000001-0000-4000-8000-000000000001', true);

select set_config('app.marketplace_seller_write', 'on', true);
insert into public.marketplace_seller_accounts (organization_id, status, approved_at)
values (current_setting('t.a')::uuid, 'approved', now())
on conflict (organization_id) do update set status = 'approved', approved_at = now();
select set_config('app.marketplace_seller_write', 'off', true);

create function pg_temp.as_user(p_uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.contact(p_slug text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  execute 'set local role service_role';
  select to_jsonb(c) into r from public.marketplace_public_product_contact(p_slug) c;
  execute 'reset role';
  return r;
end $$;

reset role;
select pg_temp.as_user(current_setting('t.seller'));
select set_config('t.p1', (public.marketplace_seller_product_save(jsonb_build_object(
  'organization_id', current_setting('t.a'), 'product_type_key', 'wallpaper', 'name_ar', 'ورق واتساب', 'name_en', 'Whatsapp paper',
  'variants', jsonb_build_array(jsonb_build_object('sku', 'WA-1', 'selling_unit', 'roll', 'price_egp', 100)))) ->> 'id'), true);
select set_config('t.loc', public.marketplace_seller_default_location(current_setting('t.a')::uuid)::text, true);
select public.marketplace_seller_stock_adjust((select id from public.marketplace_product_variants where sku = 'WA-1'),
  current_setting('t.loc')::uuid, 5, 'wa-stock-0001');
reset role;
select set_config('t.slug', (select slug from public.marketplace_products where id = current_setting('t.p1')::uuid), true);

-- a draft product leaks nothing
update public.organizations set contact_phone = '+201049100001' where id = current_setting('t.a')::uuid;
insert into app.organization_confirmed_phones (organization_id, phone_e164) values (current_setting('t.a')::uuid, '+201049100001');
select is(pg_temp.contact(current_setting('t.slug')), null::jsonb, '1 a draft product returns no row');

set local session_replication_role = replica;
update public.marketplace_products set status = 'published', published_at = now() where id = current_setting('t.p1')::uuid;
set local session_replication_role = origin;

-- no WhatsApp number: the confirmed business number
delete from public.organization_contacts where organization_id = current_setting('t.a')::uuid;
select is(pg_temp.contact(current_setting('t.slug')) ->> 'whatsapp_e164', '+201049100001', '2 no WhatsApp number: the confirmed business number');

-- a different number that is not confirmed: still the business number
insert into public.organization_contacts (organization_id, whatsapp_e164) values (current_setting('t.a')::uuid, '+201049100002');
select is(pg_temp.contact(current_setting('t.slug')) ->> 'whatsapp_e164', '+201049100001', '3 an unconfirmed different number is not offered');

-- once confirmed, the different number wins
insert into app.organization_confirmed_phones (organization_id, phone_e164) values (current_setting('t.a')::uuid, '+201049100002');
select is(pg_temp.contact(current_setting('t.slug')) ->> 'whatsapp_e164', '+201049100002', '4 a confirmed different number wins');

-- the product code is still returned
select isnt(pg_temp.contact(current_setting('t.slug')) ->> 'public_code', null::text, '5 the product code is returned');

-- nothing confirmed: nothing offered
delete from app.organization_confirmed_phones where organization_id = current_setting('t.a')::uuid;
select is(pg_temp.contact(current_setting('t.slug')) ->> 'whatsapp_e164', null::text, '6 nothing confirmed: no number');
select isnt(pg_temp.contact(current_setting('t.slug')), null::jsonb, '7 the row itself is still there');

-- the door stays service role only
set local role anon;
select throws_ok(format('select * from public.marketplace_public_product_contact(%L)', current_setting('t.slug')), '42501', null, '8 anon cannot call it');
reset role;

select * from finish();
rollback;
