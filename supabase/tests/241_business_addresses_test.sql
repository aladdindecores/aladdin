-- pgTAP: business_addresses - one structured address per branch, tenant- and branch-isolated.
create extension if not exists pgtap;

begin;
select plan(13);

select set_config('t.area', (select min(key) from app.place_cities where governorate_key = 'cairo'), true);

create function pg_temp.addr(p_id text, p_extra jsonb default '{}'::jsonb) returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'governorate_key', 'cairo', 'area_key', current_setting('t.area'),
    'street', '12 Example Street', 'building', '4', 'floor', '3', 'apartment', '7', 'landmark', 'next to the pharmacy') || p_extra;
$$;

-- A. Shape ------------------------------------------------------------------
select is((select relrowsecurity from pg_class where oid = 'public.business_addresses'::regclass), true, 'A1. RLS is on');
select is((select count(*)::int from information_schema.role_table_grants
           where table_schema = 'public' and table_name = 'business_addresses' and grantee in ('anon', 'authenticated', 'service_role') and privilege_type <> 'SELECT'),
  0, 'A2. no client write grant (writes go through the RPCs)');
select is((select count(*)::int from information_schema.role_table_grants
           where table_schema = 'public' and table_name = 'business_addresses' and grantee = 'anon'), 0, 'A3. anon has no grant at all');

-- B. The org owner saves one address per branch -----------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
select lives_ok($$select public.business_address_save('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'c1111111-cccc-4ccc-8ccc-cccccccccccc',
  pg_temp.addr('a1000000-0000-4000-8000-000000000001'))$$, 'B1. the owner saves the Cairo branch address');
select lives_ok($$select public.business_address_save('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'c2222222-cccc-4ccc-8ccc-cccccccccccc',
  pg_temp.addr('a1000000-0000-4000-8000-000000000002'))$$, 'B2. and the Sheikh Zayed branch address');
select is((select count(*)::int from public.business_addresses), 2, 'B3. the owner reads both');
select throws_ok($$select public.business_address_save('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'c1111111-cccc-4ccc-8ccc-cccccccccccc',
  pg_temp.addr('a1000000-0000-4000-8000-000000000003'))$$, '54000', null, 'B4. a second address for the same branch is refused');
select throws_ok($$select public.business_address_save('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'cb333333-cccc-4ccc-8ccc-cccccccccccc',
  pg_temp.addr('a1000000-0000-4000-8000-000000000004'))$$, '22023', null, 'B5. another organization''s branch is not found');

-- C. Branch-scoped read: staff assigned to Cairo only ----------------------------
set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';
select is((select count(*)::int from public.business_addresses), 1, 'C1. branch-limited staff reads only the address of their own branch');
select is((select branch_id::text from public.business_addresses), 'c1111111-cccc-4ccc-8ccc-cccccccccccc', 'C2. and it is the Cairo one');
select throws_ok($$select public.business_address_save('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'c1111111-cccc-4ccc-8ccc-cccccccccccc',
  pg_temp.addr('a1000000-0000-4000-8000-000000000001', '{"street":"Hijacked Road 1"}'))$$, '42501', null, 'C3. staff without branch.manage cannot edit it');

-- D. Another organization --------------------------------------------------------
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';
select is((select count(*)::int from public.business_addresses), 0, 'D1. another organization reads none of them');
select throws_ok($$select public.business_address_save('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'c1111111-cccc-4ccc-8ccc-cccccccccccc',
  pg_temp.addr('a1000000-0000-4000-8000-000000000001', '{"street":"Hijacked Road 2"}'))$$, '22023', null, 'D2. nor edit them (the organization is simply not found)');

reset role;
select * from finish();
rollback;
