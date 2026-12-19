-- Forward-fix "account-approval": restore what 20261218110001, 20261218120001, 20261218130001 and 20261218140001 changed.
-- NOT a down migration and NOT applied anywhere. Use only with the owner's explicit approval, on a hosted database, through the Supabase migration path
-- as a NEW migration (never the SQL Editor).
--   20261218130001  drops view public.organization_public_location and app._organization_public_location(); puts app.admin_user_verification_state back.
--   20261218120001  drops the four admin RPCs, admin_subject_review_state, view public.profile_verified_badge and app._profile_verified_ids();
--                   puts back app._profile_public_directory() (no 'listed' gate), app.guard_verification_update(), public.craftsman_profile_verification_submit(boolean)
--                   and the 'approved' expression of admin_organizations_list / admin_organization_detail. Previous bodies are verbatim from the Acceptance database
--                   before the release (pg_get_functiondef); same signatures, so grants are kept by create or replace.
--   20261218110001  the enum value verification_status 'revoked' CANNOT be removed (PostgreSQL has no ALTER TYPE ... DROP VALUE); it stays, unused.
-- STAYS on purpose (additive, harmless): the audit actions, the notification event types and the four notification templates added by 20261218120001.
-- SAFETY: RAISES (nothing is changed) after a later migration, or once any verification was revoked (the old code does not know that status). Proved by CI (account-approval-apply-proof).
-- ORDER: run this one BEFORE seller-description, birthday-editable, profile-addresses and org-type-engineer-contractor when those are needed too.
begin;

do $guard$
declare
  n bigint;
begin
  select count(*) into n from supabase_migrations.schema_migrations where version > '20261218140001';
  if n <> 0 then raise exception 'account-approval forward-fix refused: % later migration(s) are applied', n; end if;
  if exists (select 1 from public.verifications where status::text = 'revoked') then
    raise exception 'account-approval forward-fix refused: a revoked verification exists';
  end if;
end
$guard$;

-- 20261218140001 only re-defines admin_organization_approval_set / admin_organization_verification_revoke, which this script drops below.
-- 20261218130001 ----------------------------------------------------------
drop view if exists public.organization_public_location;
drop function if exists app._organization_public_location();

create or replace function app.admin_user_verification_state(p_is_verified boolean, p_latest public.verification_status)
 returns text
 language sql
 immutable
 set search_path to ''
as $function$
  select case
    when p_latest = 'rejected' then 'rejected'
    when p_latest = 'approved' or p_is_verified then 'verified'
    when p_latest in ('submitted', 'under_review') then 'pending'
    else 'unverified'
  end
$function$;

-- 20261218120001 ----------------------------------------------------------
drop function if exists public.admin_subject_review_state(text, uuid);
drop function if exists public.admin_organization_verification_revoke(uuid, text);
drop function if exists public.admin_organization_approval_set(uuid, boolean, text);
drop function if exists public.admin_verification_revoke(uuid, text);
drop function if exists public.admin_account_approval_set(uuid, boolean, text);
drop view if exists public.profile_verified_badge;
drop function if exists app._profile_verified_ids();

create or replace function app._profile_public_directory()
 returns table(id uuid, display_name text, headline text, bio text, avatar_media_id uuid, locality_id uuid, languages text[], persona public.persona_type, specialization text, services text[], years_experience smallint, service_areas text[], available_for_work boolean, availability_updated_at timestamp with time zone, trade_keys text[], primary_trade_key text)
 language sql
 stable security definer
 set search_path to ''
as $function$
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
$function$;

create or replace function app.guard_verification_update()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  if row(
      new.subject_type, new.user_id, new.organization_id,
      new.verification_type, new.requested_account_type,
      new.submitted_at, new.created_at, new.metadata
    ) is distinct from row(
      old.subject_type, old.user_id, old.organization_id,
      old.verification_type, old.requested_account_type,
      old.submitted_at, old.created_at, old.metadata
    ) then
    raise exception 'verification subject, type, target, submission, and metadata are immutable'
      using errcode = '23514';
  end if;

  if old.applied_at is not null and row(
      new.status, new.reviewer_id, new.reason, new.decided_at,
      new.grants_public_listing, new.applied_at, new.expires_at
    ) is distinct from row(
      old.status, old.reviewer_id, old.reason, old.decided_at,
      old.grants_public_listing, old.applied_at, old.expires_at
    ) then
    raise exception 'an applied verification is immutable' using errcode = '23514';
  end if;

  if old.status in ('approved', 'rejected', 'expired') then
    if not (
      old.status = 'approved'
      and new.status = 'approved'
      and old.applied_at is null
      and new.applied_at is not null
      and row(
        new.reviewer_id, new.reason, new.decided_at,
        new.grants_public_listing, new.expires_at
      ) is not distinct from row(
        old.reviewer_id, old.reason, old.decided_at,
        old.grants_public_listing, old.expires_at
      )
    ) then
      raise exception 'a decided or expired verification is immutable'
        using errcode = '23514';
    end if;
  end if;

  if new.grants_public_listing is distinct from old.grants_public_listing
     and not (old.status = 'under_review' and new.status = 'approved') then
    raise exception 'public-listing eligibility is set only by approval'
      using errcode = '23514';
  end if;

  return new;
end;
$function$;

create or replace function public.craftsman_profile_verification_submit(p_after_rejection boolean default false)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_uid     uuid := app.require_verified_caller();
  v_persona public.persona_type := app.effective_persona(v_uid);
  v_percent integer;
  v_v       public.verifications;
  v_id      uuid;
begin
  if v_persona is distinct from 'installer_technician' then
    raise exception 'only a craftsman profile can request verification here' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('craftsman-verification:' || v_uid::text, 0));

  v_percent := coalesce((app.profile_completion(v_uid) ->> 'percent')::integer, 0);
  if v_percent < 100 then
    return jsonb_build_object('state', 'incomplete', 'percent', v_percent, 'verification_id', null);
  end if;

  select * into v_v from public.verifications
   where subject_type = 'user' and user_id = v_uid and verification_type = 'professional'
   order by submitted_at desc nulls last, created_at desc
   limit 1
   for update;

  if found then
    if v_v.status in ('submitted', 'under_review') then
      return jsonb_build_object('state', 'already_open', 'percent', v_percent, 'verification_id', v_v.id);
    elsif v_v.status = 'approved' then
      return jsonb_build_object('state', 'approved', 'percent', v_percent, 'verification_id', v_v.id);
    elsif v_v.status = 'rejected' then
      if not coalesce(p_after_rejection, false) then
        return jsonb_build_object('state', 'rejected', 'percent', v_percent, 'verification_id', v_v.id);
      end if;
      -- Manual resubmission: the rejected row stays as decided; a NEW request is filed.
      insert into public.verifications
        (subject_type, user_id, verification_type, requested_account_type, status, submitted_at)
      values ('user', v_uid, 'professional', 'installer_technician', 'submitted', now())
      on conflict do nothing
      returning id into v_id;
      if v_id is null then
        select id into v_id from public.verifications
         where subject_type = 'user' and user_id = v_uid and status in ('draft', 'submitted', 'under_review', 'needs_more_info')
         order by submitted_at desc nulls last limit 1;
        return jsonb_build_object('state', 'already_open', 'percent', v_percent, 'verification_id', v_id);
      end if;
      perform app.record_audit_event('account.upgrade_requested', 'verification', v_id, null,
        jsonb_build_object('requested_account_type', 'installer_technician', 'resubmission_after_rejection', true, 'source', 'profile_completion'));
      return jsonb_build_object('state', 'resubmitted_after_rejection', 'percent', v_percent, 'verification_id', v_id);
    elsif v_v.status = 'needs_more_info' then
      update public.verifications
         set status = 'submitted', reviewer_id = null, reason = null
       where id = v_v.id;
      perform app.record_audit_event('account.upgrade_requested', 'verification', v_v.id, null,
        jsonb_build_object('requested_account_type', 'installer_technician', 'resubmission', true, 'source', 'profile_completion'));
      return jsonb_build_object('state', 'resubmitted', 'percent', v_percent, 'verification_id', v_v.id);
    elsif v_v.status = 'draft' then
      update public.verifications set status = 'submitted', submitted_at = now() where id = v_v.id;
      perform app.record_audit_event('account.upgrade_requested', 'verification', v_v.id, null,
        jsonb_build_object('requested_account_type', 'installer_technician', 'source', 'profile_completion'));
      return jsonb_build_object('state', 'submitted', 'percent', v_percent, 'verification_id', v_v.id);
    end if;
    -- Any other (terminal) status: do not touch it, do not file a second request.
    return jsonb_build_object('state', v_v.status::text, 'percent', v_percent, 'verification_id', v_v.id);
  end if;

  insert into public.verifications
    (subject_type, user_id, verification_type, requested_account_type, status, submitted_at)
  values ('user', v_uid, 'professional', 'installer_technician', 'submitted', now())
  on conflict do nothing
  returning id into v_id;

  if v_id is null then
    -- Lost a race with another open request (the open-request unique index): report it, file nothing.
    select id into v_id from public.verifications
     where subject_type = 'user' and user_id = v_uid and status in ('draft', 'submitted', 'under_review', 'needs_more_info')
     order by submitted_at desc nulls last limit 1;
    return jsonb_build_object('state', 'already_open', 'percent', v_percent, 'verification_id', v_id);
  end if;

  perform app.record_audit_event('account.upgrade_requested', 'verification', v_id, null,
    jsonb_build_object('requested_account_type', 'installer_technician', 'source', 'profile_completion'));
  return jsonb_build_object('state', 'submitted', 'percent', v_percent, 'verification_id', v_id);
end;
$function$;

-- The two organization Admin screens: the 'approved' expression goes back to "verified or active".
do $do$
declare
  v_oid regprocedure;
  v_def text;
  v_old constant text := 'o.is_verified then ''approved'' when o.status = ''active'' then ''revoked''';
  v_new constant text := 'o.is_verified or o.status = ''active'' then ''approved''';
begin
  for v_oid in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('admin_organizations_list', 'admin_organization_detail')
  loop
    v_def := replace(pg_get_functiondef(v_oid), chr(13), '');
    if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
      raise exception 'account-approval forward-fix: % must contain the expression exactly once', v_oid;
    end if;
    execute replace(v_def, v_old, v_new);
  end loop;
end;
$do$;

commit;
