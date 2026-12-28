-- Forward-fix "marketplace-payments": remove what 20261225090001 (payments foundation, ADR-0046 stage 1) added.
-- NOT a down migration and NOT applied anywhere. Use only with the owner's explicit approval, on a hosted database, through the Supabase migration path
-- as a NEW migration (never the SQL Editor). It drops the two admin RPCs, the four app functions, the settings table and the two ledger tables.
-- The two permission keys and their locked role rows STAY (the role-permission guard forbids removing a locked row); with the tables gone they grant nothing.
-- SAFETY: RAISES (nothing is changed) after a later migration, once a settings version was saved in Admin, or once the ledger holds a row.
begin;

do $guard$
declare
  n bigint;
begin
  select count(*) into n from supabase_migrations.schema_migrations where version > '20261225090001';
  if n <> 0 then raise exception 'marketplace-payments forward-fix refused: % later migration(s) are applied', n; end if;
  select count(*) into n from public.marketplace_payment_settings_versions where version > 1;
  if n <> 0 then raise exception 'marketplace-payments forward-fix refused: % settings version(s) were saved', n; end if;
  select count(*) into n from public.marketplace_ledger_transactions;
  if n <> 0 then raise exception 'marketplace-payments forward-fix refused: the ledger holds % transaction(s)', n; end if;
end
$guard$;

drop function public.admin_marketplace_payment_settings_save(jsonb, integer, text);
drop function public.admin_marketplace_payment_settings();
drop function app.marketplace_payment_settings_current();
drop function app.marketplace_payment_settings_check(jsonb);
drop function app.marketplace_ledger_post(text, uuid, text, jsonb, uuid, text);
drop function app.marketplace_ledger_reverse(uuid, text, uuid, text);
drop function app.marketplace_ledger_seller_balance(uuid);
drop function app.marketplace_ledger_courier_cash(uuid);
drop table public.marketplace_ledger_entries;
drop table public.marketplace_ledger_transactions;
drop table public.marketplace_payment_settings_versions;

commit;
