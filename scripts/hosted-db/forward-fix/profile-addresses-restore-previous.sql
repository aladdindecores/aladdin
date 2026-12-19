-- Forward-fix "profile-addresses": restore what 20261216100001 .. 20261216130001 changed.
-- NOT a down migration and NOT applied anywhere. Use only with the owner's explicit approval, on a hosted database, through the Supabase migration path
-- as a NEW migration (never the SQL Editor).
--   130001  drops the business_addresses table and its two RPCs.
--   120001  puts the listing condition (profiles.public_profile_status = 'listed') back into app._profile_public_directory().
--   110001  drops the one-address-per-kind trigger on marketplace_buyer_addresses.
--   100001  drops the four personal-detail RPCs and the first_name / last_name / nationality_iso2 columns of profiles.
-- ORDER: when 20261217100001 (birthday-editable) is applied too, run its forward-fix (birthday-editable-restore-previous.sql) FIRST; it is the only migration after this plan that this guard lets through.
-- SAFETY: RAISES (nothing is changed) after a later migration, or when any business address, name part or nationality was saved (dropping them loses data;
-- restore from the fresh backup instead). Proved by CI (profile-addresses-apply-proof).
begin;

do $guard$
declare
  n bigint;
begin
  select count(*) into n from supabase_migrations.schema_migrations where version > '20261216130001' and version not in ('20261217100001', '20261218100001', '20261218110001', '20261218120001', '20261218130001', '20261218140001');
  if n <> 0 then raise exception 'profile-addresses forward-fix refused: % later migration(s) are applied', n; end if;
  select count(*) into n from public.business_addresses;
  if n <> 0 then raise exception 'profile-addresses forward-fix refused: % business address(es) are saved', n; end if;
  select count(*) into n from public.profiles where first_name is not null or last_name is not null or nationality_iso2 is not null;
  if n <> 0 then raise exception 'profile-addresses forward-fix refused: % profile(s) carry a name part or nationality', n; end if;
end
$guard$;

-- 130001
drop function public.business_address_delete(uuid, uuid);
drop function public.business_address_save(uuid, uuid, jsonb);
drop table public.business_addresses;

-- 120001: the previous body and comment, verbatim from 20260901090001_trade_taxonomy.sql (same signature, columns and grants).
create or replace function app._profile_public_directory()
returns table (
  id                      uuid,
  display_name            text,
  headline                text,
  bio                     text,
  avatar_media_id         uuid,
  locality_id             uuid,
  languages               text[],
  persona                 public.persona_type,
  specialization          text,
  services                text[],
  years_experience        smallint,
  service_areas           text[],
  available_for_work      boolean,
  availability_updated_at timestamptz,
  trade_keys              text[],
  primary_trade_key       text
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.display_name, p.headline, p.bio,
         p.avatar_media_id, p.locality_id, p.languages,
         u.primary_account_type,
         io.prof_specialization,
         io.prof_services,
         io.prof_years_experience,
         io.prof_service_areas,
         p.available_for_work,
         p.availability_updated_at,
         coalesce(tr.keys, '{}'::text[]),
         tr.primary_key
  from public.profiles p
  join public.users u on u.id = p.user_id
  -- LEFT: a listed professional with no onboarding row must not disappear.
  -- (`20260831090002` — the seeded Pilot professionals are exactly that case.)
  left join public.individual_onboarding io on io.user_id = p.user_id
  -- LEFT for the same reason, and it is the COMMON case: declaring trades is
  -- optional, and a profile without them is complete, listed and findable.
  left join lateral (
    select array_agg(t.key order by ut.is_primary desc, t.sort_order, t.key) as keys,
           max(t.key) filter (where ut.is_primary)                           as primary_key
      from public.user_trades ut
      join public.trades t on t.id = ut.trade_id
     where ut.user_id = p.user_id
       and t.is_active
  ) tr on true
  where p.deleted_at is null
    and p.public_profile_status = 'listed'::public.public_profile_status
    and u.status = 'active'::public.user_status
    and u.primary_account_type is not null
    and u.primary_account_type <> 'end_consumer'::public.persona_type;
$$;

comment on function app._profile_public_directory() is
  'Internal SECURITY DEFINER reader backing public.profile_public_directory. Returns ONLY approved display columns of listed, active, non-deleted PERSONAL professional profiles: identity (name/headline/bio/languages), the persona that gates listing, the four self-declared practice columns LEFT JOINed from individual_onboarding, self-declared availability with the timestamp of its last change, and the caller''s ACTIVE canonical trades as keys (primary first, then sort_order) plus the primary key on its own. Never user_id, contacts, created_at/updated_at, deleted_at, travel radius, base address, prof_availability (the private lead-time preference), inactive trades, or any consumer_* column. A business-only identity (null persona) is never listed. Trades are projected for DISPLAY and never filter the listing (O5). Not in an exposed schema; PUBLIC execute revoked.';

-- 110001
drop trigger trg_mp_buyer_addr_one_per_kind on public.marketplace_buyer_addresses;
drop function app.mp_buyer_addr_one_per_kind();

-- 100001
drop function public.profile_set_birth_date_once(date);
drop function public.my_birth_date();
drop function public.profile_set_nationality(text);
drop function public.profile_set_name_parts(text, text);
alter table public.profiles
  drop constraint ck_profiles_first_name_len,
  drop constraint ck_profiles_last_name_len,
  drop constraint ck_profiles_nationality_iso2;
alter table public.profiles
  drop column first_name,
  drop column last_name,
  drop column nationality_iso2;

commit;
