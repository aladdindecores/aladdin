-- Forward-fix "one-account-phase2": restore what 20261223090001 and 20261224090001 changed.
-- NOT a down migration and NOT applied anywhere. Use only with the owner's explicit approval, on a hosted database, through the Supabase migration path
-- as a NEW migration (never the SQL Editor).
--   20261224090001  drops public.invitation_revoke; recreates the three co-owner functions, verbatim from 20261015090033.
--   20261223090001  drops the one-business trigger and its two functions; puts back app.may_apply_for_organization (20261015090030) and
--                   app.can_create_or_complete_business (20261015090035 with the 20261216090001 labels); unpatches public.showroom_referral_approve.
-- No row is changed: an invitation a manager cancelled stays 'revoked' (a status that already existed).
-- SAFETY: RAISES (nothing is changed) after a later migration. Proved by CI (one-account-phase2-apply-proof): the catalog is identical to the pre-release one.
begin;

do $guard$
declare
  n bigint;
begin
  select count(*) into n from supabase_migrations.schema_migrations where version > '20261224090001';
  if n <> 0 then raise exception 'one-account-phase2 forward-fix refused: % later migration(s) are applied', n; end if;
end
$guard$;

-- 20261224090001 ----------------------------------------------------------
drop function if exists public.invitation_revoke(uuid);

create or replace function public.org_co_owner_request(p_org_id uuid, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := app.require_verified_caller();
  v_org  public.organizations;
  v_open public.verifications;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_id   uuid;
begin
  if p_org_id is null then
    raise exception 'organization id is required' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    raise exception 'note must be at most 500 characters' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('org-co-owner:' || p_org_id::text || ':' || v_uid::text, 0));
  perform app._lock_org_actor(p_org_id, v_uid);

  select * into v_org from public.organizations where id = p_org_id and deleted_at is null;
  if not found or not app.is_org_member(p_org_id) then
    raise exception 'organization not found' using errcode = '42501';
  end if;
  if v_org.status <> 'active' then
    raise exception 'only an approved organization can verify a co-owner' using errcode = '22023', hint = 'org_not_approved';
  end if;
  if v_org.created_by = v_uid then
    raise exception 'the organization founder is already its primary owner' using errcode = '22023', hint = 'already_primary_owner';
  end if;
  if exists (select 1 from public.org_co_owners c
              where c.organization_id = p_org_id and c.user_id = v_uid and c.status = 'active') then
    raise exception 'you are already a verified co-owner' using errcode = '22023', hint = 'already_verified';
  end if;

  select * into v_open from public.verifications v
   where v.verification_type = 'co_owner' and v.organization_id = p_org_id
     and v.metadata ->> 'candidate_user_id' = v_uid::text
     and v.status in ('draft', 'submitted', 'under_review', 'needs_more_info')
   for update;
  if found then
    if v_open.status in ('submitted', 'under_review') then return v_open.id; end if;
    update public.verifications set status = 'cancelled', decided_at = now() where id = v_open.id;
  end if;

  insert into public.verifications (subject_type, organization_id, verification_type, status, submitted_at, metadata)
  values ('organization', p_org_id, 'co_owner', 'submitted', clock_timestamp(),
          jsonb_build_object('candidate_user_id', v_uid, 'note', v_note))
  returning id into v_id;

  perform app.record_audit_event('organization.co_owner_requested', 'verification', v_id, p_org_id,
    jsonb_build_object('candidate_user_id', v_uid));
  return v_id;
end;
$$;
revoke all on function public.org_co_owner_request(uuid, text) from public, anon;
revoke all on function public.org_co_owner_request(uuid, text) from service_role;
grant execute on function public.org_co_owner_request(uuid, text) to authenticated;

create or replace function public.org_co_owner_revoke(p_org_id uuid, p_user_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_reason text := btrim(coalesce(p_reason, ''));
  v_row    public.org_co_owners;
begin
  if not app.is_platform('administrator'::public.platform_role) then
    raise exception 'platform administrator authority required' using errcode = '42501';
  end if;
  if char_length(v_reason) < 1 or char_length(v_reason) > 2000 then
    raise exception 'a reason of 1 to 2000 characters is required' using errcode = '22023';
  end if;
  select * into v_row from public.org_co_owners c
   where c.organization_id = p_org_id and c.user_id = p_user_id and c.status = 'active' for update;
  if not found then return; end if;
  update public.org_co_owners
     set status = 'revoked', revoked_by = v_uid, revoked_at = now(), revoked_reason = v_reason
   where id = v_row.id;
  perform app.record_audit_event('organization.co_owner_revoked', 'organization', p_org_id, p_org_id,
    jsonb_build_object('user_id', p_user_id, 'reason', v_reason, 'verification_id', v_row.verification_id));
end;
$$;
revoke all on function public.org_co_owner_revoke(uuid, uuid, text) from public, anon;
revoke all on function public.org_co_owner_revoke(uuid, uuid, text) from service_role;
grant execute on function public.org_co_owner_revoke(uuid, uuid, text) to authenticated;

create or replace function public.my_co_owner_state()
returns table (
  organization_id   uuid,
  name              text,
  relationship      text,
  request_id        uuid,
  request_status    text,
  reason            text,
  can_request       boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, o.name,
         case when o.created_by = (select auth.uid()) then 'primary_owner'
              when app.is_verified_co_owner((select auth.uid()), o.id) then 'verified_co_owner'
              else 'member' end,
         r.id,
         case r.status::text
           when 'submitted' then 'pending_review' when 'under_review' then 'pending_review'
           when 'needs_more_info' then 'needs_changes' when 'rejected' then 'rejected' end,
         r.reason,
         (o.created_by <> (select auth.uid())
            and not app.is_verified_co_owner((select auth.uid()), o.id)
            and coalesce(r.status::text, 'none') not in ('submitted', 'under_review'))
    from public.organizations o
    join public.memberships m on m.organization_id = o.id and m.user_id = (select auth.uid()) and m.status = 'active'
    left join lateral (
      select v.* from public.verifications v
       where v.verification_type = 'co_owner' and v.organization_id = o.id
         and v.metadata ->> 'candidate_user_id' = (select auth.uid())::text
         and v.status in ('submitted', 'under_review', 'needs_more_info', 'rejected')
       order by v.submitted_at desc, v.created_at desc limit 1
    ) r on true
   where o.deleted_at is null and o.status = 'active'
   order by o.created_at;
$$;
revoke all on function public.my_co_owner_state() from public, anon;
revoke all on function public.my_co_owner_state() from service_role;
grant execute on function public.my_co_owner_state() to authenticated;

-- 20261223090001 ----------------------------------------------------------
drop trigger if exists enforce_one_business on public.memberships;
drop function if exists app.enforce_one_business();

create or replace function app.may_apply_for_organization(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_uid is not null
     and app.application_slot(p_uid) in ('first_available', 'additional_available');
$$;
revoke all on function app.may_apply_for_organization(uuid) from public, anon, authenticated;

create or replace function app.can_create_or_complete_business(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    p_uid is not null
    and (
      exists (
        select 1 from public.business_creation_drafts d
        where d.user_id = p_uid and d.completed_at is null
      )
      or (
        not exists (
          select 1 from public.users u
          where u.id = p_uid and u.primary_account_type in ('sales', 'installer_technician')
        )
        and not exists (
          select 1 from public.individual_onboarding io
          where io.user_id = p_uid and io.prof_concrete_type in ('sales', 'installer_technician')
        )
        and (
          (
            not app.has_personal_persona(p_uid)
            and exists (
              select 1 from public.onboarding_progress op
              where op.user_id = p_uid
                and op.selected_track = 'business'
                and op.selected_org_type in
                  ('showroom_dealer', 'supplier', 'manufacturer', 'importer', 'engineer', 'contractor')
            )
          )
          or coalesce(app.effective_persona(p_uid) in ('engineer', 'contractor'), false)
          -- OWNERSHIP of any APPROVED organization (founder, or an Admin-verified co-owner), whatever its type.
          -- The type of organization that may then be requested is still governed by the draft RPCs
          -- (e.g. a contractor organization needs the Contractor persona).
          or exists (
            select 1
            from app.owned_org_ids(p_uid) owned (id)
            join public.organizations o on o.id = owned.id
            where o.status = 'active'::public.org_status
          )
        )
      )
    ),
    false
  );
$$;
revoke all on function app.can_create_or_complete_business(uuid) from public, anon, authenticated, service_role;

do $do$
declare
  v_def   text := pg_get_functiondef('public.showroom_referral_approve(uuid,uuid,text,text,text,text)'::regprocedure);
  v_if    constant text := 'if not app.is_sales_persona(v_f.referred_by) or coalesce(app.account_business_id(v_f.referred_by), v_org_id) = v_org_id then' || chr(10) || '  ';
  v_end   constant text := 'where id = v_rid and status <> ''approved'';';
begin
  if position(v_if in v_def) = 0 or position(v_end || chr(10) || '  end if;' in v_def) = 0 then
    raise exception 'one-account-phase2 forward-fix: showroom_referral_approve is not in the released shape';
  end if;
  execute replace(replace(v_def, v_if, ''), v_end || chr(10) || '  end if;', v_end);
end;
$do$;

drop function if exists app.account_business_id(uuid);

commit;
