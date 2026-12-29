-- pgTAP: what the legal pages may read about payments (20261230130001_marketplace_public_payment_rules.sql).
create extension if not exists pgtap;

begin;
select plan(5);

update public.marketplace_platform_settings set central_payment_enabled = false;
select is(public.marketplace_public_payment_rules(), null, 'buyers pay the showroom: nothing to say');
update public.marketplace_platform_settings set central_payment_enabled = true;
select is(public.marketplace_public_payment_rules() ->> 'change_mind_deduct', 'both', 'the setting in force');
insert into public.marketplace_payment_settings_versions (version, settings, reason) select version + 1, settings || '{"change_mind_deduct":"none"}', 'test' from app.marketplace_payment_settings_current();
select is(public.marketplace_public_payment_rules() ->> 'change_mind_deduct', 'none', 'a new version changes the answer');
select is((select array_agg(k order by k) from jsonb_object_keys(public.marketplace_public_payment_rules()) k), array['change_mind_deduct', 'pickup_enabled', 'since'], 'no other setting is public');
select ok(has_function_privilege('anon', 'public.marketplace_public_payment_rules()', 'EXECUTE'), 'a visitor without an account may read it');

select * from finish();
rollback;
