-- pgTAP: product contact (20261213100001_marketplace_product_contact.sql)
--   A. SHAPE   - service role only, SECURITY DEFINER, empty search_path.
--   B. ANSWERS - nothing for an unknown or malformed slug; nothing for a product that is not public (a draft).
create extension if not exists pgtap;

begin;
select plan(5);

select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = 'marketplace_public_product_contact'
             and p.prosecdef and exists (select 1 from unnest(p.proconfig) c where c = 'search_path=""')
             and has_function_privilege('service_role', p.oid, 'execute')
             and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')), 1,
  'A1. the product contact read is service-role only');
select is((select count(*)::int from public.marketplace_public_product_contact('no-such-product')), 0, 'B1. an unknown product has no contact');
select is((select count(*)::int from public.marketplace_public_product_contact('Bad Slug!')), 0, 'B2. a malformed slug is refused quietly');
select is((select count(*)::int from public.marketplace_public_product_contact(null)), 0, 'B3. a null slug is refused quietly');

insert into public.organization_contacts (organization_id, whatsapp_e164, show_whatsapp)
values ('9c000000-cccc-4ccc-8ccc-000000000001', '+201000000001', false)
on conflict (organization_id) do update set whatsapp_e164 = '+201000000001', show_whatsapp = false;
select is((select count(*)::int from public.marketplace_public_product_contact((select slug from public.marketplace_products
            where seller_organization_id = '9c000000-cccc-4ccc-8ccc-000000000001' and status <> 'published' limit 1))), 0,
  'B4. a product that is not published gives no number');

select * from finish();
rollback;
