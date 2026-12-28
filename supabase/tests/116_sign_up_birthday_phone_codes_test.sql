-- Sign-up birthday stays private and the pre-R2 verification code table is gone.
create extension if not exists pgtap;
begin;
select plan(4);

select ok(
  not has_column_privilege('authenticated', 'public.users', 'birth_date', 'UPDATE')
  and not has_column_privilege('anon', 'public.users', 'birth_date', 'SELECT'),
  'clients cannot write a birthday and anon cannot read one');

select is(
  (select count(*)::int from information_schema.columns
   where table_schema = 'public' and table_name = 'profile_public_directory' and column_name = 'birth_date'),
  0, 'the public directory never exposes a birthday');

select is(
  (select pg_get_constraintdef(oid) from pg_constraint where conname = 'ck_users_birth_date_range'),
  'CHECK (((birth_date IS NULL) OR (birth_date >= ''1900-01-01''::date)))',
  'a birthday before 1900 is rejected');

select is(
  to_regclass('public.phone_verification_challenges'), null,
  'the pre-R2 code table is retired (RF-001); app.phone_verification_challenges is the only authority');

select * from finish();
rollback;
