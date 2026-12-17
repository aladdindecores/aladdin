-- ===========================================================================
-- Public professional directory: no listing switch.
--
-- Whether a professional appears in the directory used to depend on
-- profiles.public_profile_status = 'listed' (set when verification was
-- approved, cleared when it was revoked). That switch is retired as a feature:
-- every active, non-deleted professional account is in the directory.
--
-- Only the WHERE clause changes. The signature, the approved columns, the
-- security-definer / search_path setup and the existing grants are exactly
-- those of 20260901090001_trade_taxonomy.sql, so the view
-- public.profile_public_directory, public.public_profile_reviews and
-- public.craftsman_contact (which all read through this function) keep working
-- and now follow the new rule. Nothing about what is exposed changes: still no
-- user id, contact, timestamp, address or private preference. A professional
-- keeps control of what they publish through their own contact-visibility
-- flags, which this migration does not touch.
--
-- The column public_profile_status itself is left in place (admin screens read
-- it); it simply no longer gates the directory.
-- ===========================================================================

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
  left join public.individual_onboarding io on io.user_id = p.user_id
  left join lateral (
    select array_agg(t.key order by ut.is_primary desc, t.sort_order, t.key) as keys,
           max(t.key) filter (where ut.is_primary)                           as primary_key
      from public.user_trades ut
      join public.trades t on t.id = ut.trade_id
     where ut.user_id = p.user_id
       and t.is_active
  ) tr on true
  where p.deleted_at is null
    and u.status = 'active'::public.user_status
    and u.primary_account_type is not null
    and u.primary_account_type <> 'end_consumer'::public.persona_type;
$$;

comment on function app._profile_public_directory() is
  'Internal SECURITY DEFINER reader backing public.profile_public_directory. Returns ONLY approved display columns of active, non-deleted PERSONAL professional profiles (every professional account; there is no listing switch). Same columns and exposure rules as 20260901090001. Never user_id, contacts, created_at/updated_at, deleted_at, travel radius, base address, the private lead-time preference, inactive trades, or any consumer_* column. A business-only identity (null persona) and an end consumer are never returned.';
