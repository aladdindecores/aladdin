-- Forward-fix "retire-legacy-challenges": put back public.phone_verification_challenges exactly as 20261028090001 created it, EMPTY.
-- NOT a down migration and NOT applied anywhere. Use only with the owner's explicit approval, on a hosted database, through the Supabase migration path
-- as a NEW migration (never the SQL Editor). The dropped table held only short-lived one-time codes, so there are no rows to bring back.
-- SAFETY: RAISES (nothing is changed) after a later migration.
begin;

do $guard$
declare
  n bigint;
begin
  select count(*) into n from supabase_migrations.schema_migrations where version > '20261228090001';
  if n <> 0 then raise exception 'retire-legacy-challenges forward-fix refused: % later migration(s) are applied', n; end if;
end
$guard$;

create table public.phone_verification_challenges (
  id           uuid primary key default extensions.gen_random_uuid(),
  purpose      text        not null,
  phone_e164   text        not null,
  code_hash    text        not null,
  attempts     smallint    not null default 0,
  expires_at   timestamptz not null,
  consumed_at  timestamptz,
  created_at   timestamptz not null default now(),
  constraint ck_phone_verification_challenges_purpose check (purpose in ('sign_up')),
  constraint ck_phone_verification_challenges_phone check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  constraint ck_phone_verification_challenges_hash check (code_hash ~ '^[0-9a-f]{64}$'),
  constraint ck_phone_verification_challenges_attempts check (attempts between 0 and 10),
  constraint ck_phone_verification_challenges_expiry check (expires_at > created_at and expires_at <= created_at + interval '30 minutes')
);

comment on table public.phone_verification_challenges is
  'WhatsApp verification codes for mobile-number sign-up. HMAC of the code only, bounded attempts, short expiry. service_role only.';

-- Send-rate checks read the recent challenges for one number.
create index ix_phone_verification_challenges_phone_created
  on public.phone_verification_challenges (phone_e164, created_at desc);

alter table public.phone_verification_challenges enable row level security;

revoke all on public.phone_verification_challenges from public, anon, authenticated;
grant select, insert, update, delete on public.phone_verification_challenges to service_role;

commit;
