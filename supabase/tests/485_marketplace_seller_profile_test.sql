-- pgTAP: seller storefront profile fields (20261213110001_marketplace_seller_profile.sql)
-- Fixture (seed-pilot): showroom A 9c000000-...001. The seller has no published reviews here, so the rating answer is empty
-- but well formed; the existing 220 tests keep covering visibility and the old fields.
create extension if not exists pgtap;

begin;
select plan(6);

select set_config('t.a', '9c000000-cccc-4ccc-8ccc-000000000001', true);
select set_config('app.marketplace_seller_write', 'on', true);
insert into public.marketplace_seller_accounts (organization_id, status, approved_at)
values (current_setting('t.a')::uuid, 'approved', timestamptz '2025-03-04 10:00:00+00')
on conflict (organization_id) do update set status = 'approved', approved_at = timestamptz '2025-03-04 10:00:00+00';
select set_config('app.marketplace_seller_write', 'off', true);
update public.organizations set slug = 'profile-showroom-a' where id = current_setting('t.a')::uuid;

select is((public.marketplace_public_seller('profile-showroom-a') ->> 'since')::timestamptz, timestamptz '2025-03-04 10:00:00+00', 'A1. the storefront carries the approval date');
select is((public.marketplace_public_seller('profile-showroom-a') ->> 'rating_count')::int, 0, 'A2. no published reviews: a zero count');
select is(public.marketplace_public_seller('profile-showroom-a') -> 'rating_avg', 'null'::jsonb, 'A3. ...and no average');
select is(jsonb_array_length(public.marketplace_public_seller('profile-showroom-a') -> 'rating_hist'), 5, 'A4. the histogram has five places (5 stars down to 1)');
select is(public.marketplace_public_seller('profile-showroom-a') ->> 'name', (select name from public.organizations where id = current_setting('t.a')::uuid), 'A5. the old fields are unchanged');
select is(public.marketplace_public_seller('no-such-showroom'), null, 'A6. an unknown seller is still null');

select * from finish();
rollback;
