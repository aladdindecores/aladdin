-- migration-policy: destructive-reviewed - restores a WHERE clause on a reader function, re-creates one CHECK constraint with more allowed values, adds functions; no row is deleted.
-- ===========================================================================
-- Account approval, verification and revocation (professionals and organizations).
--
-- TWO SEPARATE FACTS, for a person and for an organization alike:
--   APPROVAL     decides whether the account appears in the public directory.
--                person        = profiles.public_profile_status = 'listed'
--                organization  = organizations.is_verified (with status 'active')
--   VERIFICATION decides only the "verified" badge; it never hides anyone.
--                person        = an approved professional verification (public.verifications)
--                organization  = organizations.business_verified_at
--
-- 1. The directory reader needs the approval again (removed by 20261216120001). Same signature and columns.
-- 2. Admin RPCs (users.verify / organizations.verify, audit + notification each):
--      admin_account_approval_set(user, approved, reason)        approve / revoke approval of a person
--      admin_verification_revoke(user, reason)                   take back the badge of a person
--      admin_organization_approval_set(org, approved, reason)    approve / revoke approval of an organization
--      admin_organization_verification_revoke(org, reason)       take back the badge of an organization
-- 3. A person whose profile completion drops below 100% loses the badge automatically (the existing post-save hook,
--    craftsman_profile_verification_submit, does it) and is told; back at 100% a NEW request is filed for review.
--    An organization's verification is documents based and is never revoked automatically.
-- 4. public.profile_verified_badge: which listed profiles carry the badge (the directory view keeps its shape).
-- ===========================================================================

select app.audit_actions_add(array[
  'account.approved', 'account.approval_revoked', 'verification.revoked', 'verification.auto_revoked',
  'organization.approved', 'organization.approval_revoked', 'organization.verification_revoked'
]);

create or replace function pg_temp.extend_in_check(p_table regclass, p_constraint text, p_column text, p_new text[])
returns void language plpgsql as $f$
declare
  v_def  text;
  v_vals text[];
begin
  select pg_get_constraintdef(c.oid) into v_def from pg_constraint c where c.conrelid = p_table and c.conname = p_constraint;
  if v_def is null then raise exception 'constraint % not found', p_constraint; end if;
  select coalesce(array_agg(distinct m[1]), '{}') into v_vals from regexp_matches(v_def, '''([^'']+)''::text', 'g') as m;
  v_vals := (select array_agg(distinct x order by x) from unnest(v_vals || p_new) x);
  execute format('alter table %s drop constraint %I', p_table, p_constraint);
  execute format('alter table %s add constraint %I check (%I in (%s))', p_table, p_constraint, p_column,
                 (select string_agg(quote_literal(x), ', ' order by x) from unnest(v_vals) x));
end;
$f$;

select pg_temp.extend_in_check('public.notifications'::regclass, 'ck_notifications_event_type_known', 'event_type',
  array['account.approved', 'account.approval_revoked', 'verification.revoked', 'verification.auto_revoked']);

insert into public.notification_templates
  (key, event_type, variables, default_title_ar, default_body_ar, default_title_en, default_body_en) values
  ('account.approved', 'account.approved', array['reason_text'],
   'تمت الموافقة على حسابك', 'تمت الموافقة على حسابك وأصبح ظاهرًا في الدليل.',
   'Your account was approved', 'Your account was approved and now appears in the directory.'),
  ('account.approval_revoked', 'account.approval_revoked', array['reason_text'],
   'أُلغيت الموافقة على حسابك', 'أُلغيت الموافقة على حسابك ولم يعد ظاهرًا في الدليل.{reason_text}',
   'Your account approval was withdrawn', 'Your account approval was withdrawn and it no longer appears in the directory.{reason_text}'),
  ('verification.revoked', 'verification.revoked', array['reason_text'],
   'أُلغي توثيق حسابك', 'أُلغيت علامة «موثّق» من حسابك. حسابك ما زال ظاهرًا في الدليل.{reason_text}',
   'Your verification was withdrawn', 'The verified badge was removed from your account. Your account still appears in the directory.{reason_text}'),
  ('verification.auto_revoked', 'verification.auto_revoked', array[]::text[],
   'أُلغي توثيق حسابك', 'انخفضت نسبة اكتمال ملفك عن 100% فأُلغيت علامة «موثّق». أكمل ملفك وسنرسل طلب توثيق جديدًا تلقائيًا.',
   'Your verification was withdrawn', 'Your profile completion dropped below 100%, so the verified badge was removed. Complete your profile and a new verification request is sent automatically.')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 0. The verification immutability guard (20260804090001) forbids any change to a decided verification, which is right for
--     everything except one step: an Admin (or the completion rule) taking an APPROVED badge back. That single transition
--     approved -> revoked is now allowed (applied_at is cleared by the revoke); a revoked verification is terminal like a rejected one.
--     Everything else the guard enforced is unchanged.
create or replace function app.guard_verification_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_revoking boolean := old.status = 'approved' and new.status = 'revoked' and new.applied_at is null;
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

  if old.applied_at is not null and not v_revoking and row(
      new.status, new.reviewer_id, new.reason, new.decided_at,
      new.grants_public_listing, new.applied_at, new.expires_at
    ) is distinct from row(
      old.status, old.reviewer_id, old.reason, old.decided_at,
      old.grants_public_listing, old.applied_at, old.expires_at
    ) then
    raise exception 'an applied verification is immutable' using errcode = '23514';
  end if;

  if old.status in ('approved', 'rejected', 'expired', 'revoked') then
    if not (
      v_revoking
      or (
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
$$;

revoke execute on function app.guard_verification_update() from public;

-- ---------------------------------------------------------------------------
-- 1. Directory: approval gate back (signature and columns unchanged)
-- ---------------------------------------------------------------------------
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
    and p.public_profile_status = 'listed'::public.public_profile_status
    and u.status = 'active'::public.user_status
    and u.primary_account_type is not null
    and u.primary_account_type <> 'end_consumer'::public.persona_type;
$$;

comment on function app._profile_public_directory() is
  'Internal SECURITY DEFINER reader backing public.profile_public_directory. Returns ONLY approved display columns of APPROVED (public_profile_status = listed), active, non-deleted PERSONAL professional profiles. Same columns and exposure rules as 20261216120001. Never user_id, contacts, created_at/updated_at, deleted_at, travel radius, base address, the private lead-time preference, inactive trades, or any consumer_* column. A business-only identity (null persona) and an end consumer are never returned.';

-- ---------------------------------------------------------------------------
-- 4. The badge, as its own view (the directory view keeps its shape)
-- ---------------------------------------------------------------------------
create or replace function app._profile_verified_ids()
returns table (id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id
  from app._profile_public_directory() d
  join public.profiles p on p.id = d.id
  where exists (
    select 1 from public.verifications v
     where v.subject_type = 'user' and v.user_id = p.user_id
       and v.verification_type = 'professional' and v.status = 'approved'
  );
$$;
comment on function app._profile_verified_ids() is
  'Internal SECURITY DEFINER reader behind public.profile_verified_badge: the ids of directory profiles that hold an approved professional verification. Ids only.';
revoke execute on function app._profile_verified_ids() from public;
grant execute on function app._profile_verified_ids() to anon, authenticated, service_role;

create view public.profile_verified_badge
  with (security_invoker = true) as
  select id from app._profile_verified_ids();
comment on view public.profile_verified_badge is
  'Ids of listed professional profiles that carry the verified badge. Verification never hides a profile; approval (profile_public_directory) does.';
revoke all on public.profile_verified_badge from anon, authenticated, service_role;
grant select on public.profile_verified_badge to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2a. Person: approve / revoke approval
-- ---------------------------------------------------------------------------
create or replace function public.admin_account_approval_set(p_user_id uuid, p_approved boolean, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a         record;
  v_reason  text := app.admin_clean_reason(p_reason);
  v_persona public.persona_type;
  v_before  public.public_profile_status;
  v_after   public.public_profile_status;
begin
  perform app.admin_require('users.verify');
  select * into a from app.admin_actor();
  if p_approved is null then
    raise exception 'approved or revoked is required' using errcode = '22023';
  end if;
  if p_user_id = a.user_id then
    raise exception 'you cannot change the approval of your own account' using errcode = '42501';
  end if;
  if not a.is_super and app.admin_rank_of(p_user_id) >= a.rank then
    raise exception 'you cannot change the approval of Admin Staff at or above your own rank' using errcode = '42501';
  end if;
  v_persona := app.effective_persona(p_user_id);
  if v_persona is null or v_persona not in ('engineer', 'installer_technician', 'contractor', 'sales') then
    raise exception 'only a professional account can be approved' using errcode = '22023';
  end if;
  select public_profile_status into v_before from public.profiles where user_id = p_user_id and deleted_at is null for update;
  if not found then
    raise exception 'profile not found' using errcode = 'P0002';
  end if;
  v_after := case when p_approved then 'listed' else 'hidden' end::public.public_profile_status;
  if v_before = v_after then
    return jsonb_build_object('approved', p_approved, 'changed', false);
  end if;

  update public.profiles set public_profile_status = v_after where user_id = p_user_id;

  perform app.record_audit_event(case when p_approved then 'account.approved' else 'account.approval_revoked' end,
    'user', p_user_id, null,
    jsonb_build_object('subject_user_id', p_user_id) || case when v_reason is null then '{}'::jsonb else jsonb_build_object('reason', v_reason) end);
  perform app.notify_from_template(p_user_id, null,
    case when p_approved then 'account.approved' else 'account.approval_revoked' end,
    'user', p_user_id, '/home/profile', '{}'::jsonb,
    jsonb_build_object('reason_text', case when v_reason is null then '' else ' السبب: ' || v_reason end),
    jsonb_build_object('reason_text', case when v_reason is null then '' else ' Reason: ' || v_reason end));
  return jsonb_build_object('approved', p_approved, 'changed', true);
end;
$$;
revoke execute on function public.admin_account_approval_set(uuid, boolean, text) from public, anon;
grant execute on function public.admin_account_approval_set(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2b. Person: take back the badge (the profile stays listed)
-- ---------------------------------------------------------------------------
create or replace function public.admin_verification_revoke(p_user_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a        record;
  v_reason text := app.admin_clean_reason(p_reason);
  v_id     uuid;
begin
  perform app.admin_require('users.verify');
  select * into a from app.admin_actor();
  if p_user_id = a.user_id then
    raise exception 'you cannot revoke the verification of your own account' using errcode = '42501';
  end if;
  if not a.is_super and app.admin_rank_of(p_user_id) >= a.rank then
    raise exception 'you cannot revoke the verification of Admin Staff at or above your own rank' using errcode = '42501';
  end if;
  select v.id into v_id from public.verifications v
   where v.subject_type = 'user' and v.user_id = p_user_id and v.verification_type = 'professional' and v.status = 'approved'
   order by v.decided_at desc nulls last limit 1 for update;
  if v_id is null then
    return jsonb_build_object('revoked', false, 'changed', false);
  end if;

  update public.verifications
     set status = 'revoked', applied_at = null, decided_at = now(), reviewer_id = a.user_id,
         reason = v_reason
   where id = v_id;

  perform app.record_audit_event('verification.revoked', 'verification', v_id, null,
    jsonb_build_object('subject_user_id', p_user_id) || case when v_reason is null then '{}'::jsonb else jsonb_build_object('reason', v_reason) end);
  perform app.notify_from_template(p_user_id, null, 'verification.revoked', 'verification', v_id, '/home/profile', '{}'::jsonb,
    jsonb_build_object('reason_text', case when v_reason is null then '' else ' السبب: ' || v_reason end),
    jsonb_build_object('reason_text', case when v_reason is null then '' else ' Reason: ' || v_reason end));
  return jsonb_build_object('revoked', true, 'changed', true, 'verification_id', v_id);
end;
$$;
revoke execute on function public.admin_verification_revoke(uuid, text) from public, anon;
grant execute on function public.admin_verification_revoke(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2c. Organization: approve / revoke approval (hides it; the badge is untouched)
-- ---------------------------------------------------------------------------
create or replace function public.admin_organization_approval_set(p_organization_id uuid, p_approved boolean, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a        record;
  v_reason text := app.admin_clean_reason(p_reason);
  v_org    public.organizations;
begin
  perform app.admin_require('organizations.verify');
  select * into a from app.admin_actor();
  if p_approved is null then
    raise exception 'approved or revoked is required' using errcode = '22023';
  end if;
  select * into v_org from public.organizations where id = p_organization_id and deleted_at is null for update;
  if not found then
    raise exception 'organization not found' using errcode = 'P0002';
  end if;
  if app.is_org_member(p_organization_id) then
    raise exception 'you cannot change the approval or the badge of your own organization' using errcode = '42501';
  end if;
  if p_approved and v_org.status <> 'active' then
    raise exception 'only an active organization can be approved here' using errcode = '22023';
  end if;
  if v_org.is_verified = p_approved then
    return jsonb_build_object('approved', p_approved, 'changed', false);
  end if;

  update public.organizations set is_verified = p_approved where id = p_organization_id;

  perform app.record_audit_event(case when p_approved then 'organization.approved' else 'organization.approval_revoked' end,
    'organization', p_organization_id, p_organization_id,
    case when v_reason is null then '{}'::jsonb else jsonb_build_object('reason', v_reason) end);
  perform app.notify_from_template(m.user_id, p_organization_id,
    case when p_approved then 'account.approved' else 'account.approval_revoked' end,
    'organization', p_organization_id, '/b2b/organization', '{}'::jsonb,
    jsonb_build_object('reason_text', case when v_reason is null then '' else ' السبب: ' || v_reason end),
    jsonb_build_object('reason_text', case when v_reason is null then '' else ' Reason: ' || v_reason end))
  from public.memberships m
  join public.membership_capabilities c on c.membership_id = m.id and c.capability_key = 'org.manage'
  where m.organization_id = p_organization_id and m.status = 'active';
  return jsonb_build_object('approved', p_approved, 'changed', true);
end;
$$;
revoke execute on function public.admin_organization_approval_set(uuid, boolean, text) from public, anon;
grant execute on function public.admin_organization_approval_set(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2d. Organization: take back the badge only (the organization stays listed)
-- ---------------------------------------------------------------------------
create or replace function public.admin_organization_verification_revoke(p_organization_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a        record;
  v_reason text := app.admin_clean_reason(p_reason);
  v_org    public.organizations;
begin
  perform app.admin_require('organizations.verify');
  select * into a from app.admin_actor();
  select * into v_org from public.organizations where id = p_organization_id and deleted_at is null for update;
  if not found then
    raise exception 'organization not found' using errcode = 'P0002';
  end if;
  if app.is_org_member(p_organization_id) then
    raise exception 'you cannot revoke the badge of your own organization' using errcode = '42501';
  end if;
  if v_org.business_verified_at is null then
    return jsonb_build_object('revoked', false, 'changed', false);
  end if;

  update public.verifications set status = 'revoked', applied_at = null, decided_at = now(), reviewer_id = a.user_id, reason = v_reason
   where id = v_org.business_verification_id and status = 'approved';
  update public.organizations set business_verified_at = null, business_verification_id = null where id = p_organization_id;

  perform app.record_audit_event('organization.verification_revoked', 'organization', p_organization_id, p_organization_id,
    case when v_reason is null then '{}'::jsonb else jsonb_build_object('reason', v_reason) end);
  perform app.notify_from_template(m.user_id, p_organization_id, 'verification.revoked', 'organization', p_organization_id,
    '/b2b/organization', '{}'::jsonb,
    jsonb_build_object('reason_text', case when v_reason is null then '' else ' السبب: ' || v_reason end),
    jsonb_build_object('reason_text', case when v_reason is null then '' else ' Reason: ' || v_reason end))
  from public.memberships m
  join public.membership_capabilities c on c.membership_id = m.id and c.capability_key = 'org.manage'
  where m.organization_id = p_organization_id and m.status = 'active';
  return jsonb_build_object('revoked', true, 'changed', true);
end;
$$;
revoke execute on function public.admin_organization_verification_revoke(uuid, text) from public, anon;
grant execute on function public.admin_organization_verification_revoke(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Automatic withdrawal below 100%, automatic new request at 100%
--    (patch of craftsman_profile_verification_submit; each patch must match exactly once)
-- ---------------------------------------------------------------------------
do $do$
declare
  v_oid regprocedure := 'public.craftsman_profile_verification_submit(boolean)'::regprocedure;
  v_def text := replace(pg_get_functiondef(v_oid), chr(13), '');
  v_old1 constant text := '  if v_percent < 100 then
    return jsonb_build_object(''state'', ''incomplete'', ''percent'', v_percent, ''verification_id'', null);
  end if;';
  v_new1 constant text := '  if v_percent < 100 then
    -- An approved verification does not survive an incomplete profile: take the badge back and tell the owner.
    select * into v_v from public.verifications
     where subject_type = ''user'' and user_id = v_uid and verification_type = ''professional'' and status = ''approved''
     order by decided_at desc nulls last limit 1 for update;
    if found then
      update public.verifications set status = ''revoked'', applied_at = null, decided_at = now(),
             reason = null where id = v_v.id;
      perform app.record_audit_event(''verification.auto_revoked'', ''verification'', v_v.id, null,
        jsonb_build_object(''subject_user_id'', v_uid, ''percent'', v_percent));
      perform app.notify_from_template(v_uid, null, ''verification.auto_revoked'', ''verification'', v_v.id,
        ''/home/profile'', ''{}''::jsonb, null, null);
      return jsonb_build_object(''state'', ''incomplete'', ''percent'', v_percent, ''verification_id'', null, ''verification_revoked'', true);
    end if;
    return jsonb_build_object(''state'', ''incomplete'', ''percent'', v_percent, ''verification_id'', null);
  end if;';
  v_old2 constant text := '    elsif v_v.status = ''needs_more_info'' then';
  v_new2 constant text := '    elsif v_v.status = ''revoked'' then
      -- Back at 100% after a withdrawal: ONE new request goes to review.
      insert into public.verifications
        (subject_type, user_id, verification_type, requested_account_type, status, submitted_at)
      values (''user'', v_uid, ''professional'', ''installer_technician'', ''submitted'', now())
      on conflict do nothing
      returning id into v_id;
      if v_id is null then
        select id into v_id from public.verifications
         where subject_type = ''user'' and user_id = v_uid and status in (''draft'', ''submitted'', ''under_review'', ''needs_more_info'')
         order by submitted_at desc nulls last limit 1;
        return jsonb_build_object(''state'', ''already_open'', ''percent'', v_percent, ''verification_id'', v_id);
      end if;
      perform app.record_audit_event(''account.upgrade_requested'', ''verification'', v_id, null,
        jsonb_build_object(''requested_account_type'', ''installer_technician'', ''source'', ''profile_completion'', ''after_revoke'', true));
      return jsonb_build_object(''state'', ''submitted'', ''percent'', v_percent, ''verification_id'', v_id);
    elsif v_v.status = ''needs_more_info'' then';
begin
  if (length(v_def) - length(replace(v_def, v_old1, ''))) <> length(v_old1) then
    raise exception 'auto-revoke patch 1: expected exactly one match';
  end if;
  v_def := replace(v_def, v_old1, v_new1);
  if (length(v_def) - length(replace(v_def, v_old2, ''))) <> length(v_old2) then
    raise exception 'auto-revoke patch 2: expected exactly one match';
  end if;
  execute replace(v_def, v_old2, v_new2);
end;
$do$;

-- ---------------------------------------------------------------------------
-- 5. What the Admin screens need to draw the two decisions of ONE account (read only)
-- ---------------------------------------------------------------------------
create or replace function public.admin_subject_review_state(p_subject_type text, p_subject_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org public.organizations;
begin
  if p_subject_type = 'user' then
    perform app.admin_require('users.verify');
    return (
      select jsonb_build_object(
        'approved', p.public_profile_status = 'listed'::public.public_profile_status,
        'verified', exists (select 1 from public.verifications v
                             where v.subject_type = 'user' and v.user_id = p_subject_id
                               and v.verification_type = 'professional' and v.status = 'approved'),
        'persona', u.primary_account_type)
      from public.users u
      join public.profiles p on p.user_id = u.id and p.deleted_at is null
      where u.id = p_subject_id);
  elsif p_subject_type = 'organization' then
    perform app.admin_require('organizations.verify');
    select * into v_org from public.organizations where id = p_subject_id and deleted_at is null;
    if not found then
      return null;
    end if;
    return jsonb_build_object('approved', v_org.is_verified, 'verified', v_org.business_verified_at is not null,
                              'status', v_org.status);
  end if;
  raise exception 'a user or organization subject is required' using errcode = '22023';
end;
$$;
revoke execute on function public.admin_subject_review_state(text, uuid) from public, anon;
grant execute on function public.admin_subject_review_state(text, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. The Admin organization list and detail say "revoked" for an active organization whose approval was taken back
--    (is_verified = false while status = 'active'); before, an active organization always read as approved.
-- ---------------------------------------------------------------------------
do $do$
declare
  v_oid regprocedure;
  v_def text;
  v_old constant text := 'o.is_verified or o.status = ''active'' then ''approved''';
  v_new constant text := 'o.is_verified then ''approved'' when o.status = ''active'' then ''revoked''';
begin
  for v_oid in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('admin_organizations_list', 'admin_organization_detail')
  loop
    v_def := replace(pg_get_functiondef(v_oid), chr(13), '');
    if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
      raise exception 'approval_state patch: % must contain the expression exactly once', v_oid;
    end if;
    execute replace(v_def, v_old, v_new);
  end loop;
end;
$do$;
