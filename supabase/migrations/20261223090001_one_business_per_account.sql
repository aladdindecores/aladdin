-- One login holds at most one business (owner decision 2026-12-19; spec
-- docs/superpowers/specs/2026-12-19-one-login-one-account-design.md, phase 2).
--
-- "Has a business" = an active or suspended membership in a live organization that is not archived (an abandoned
-- application). A pending invitation does not count, or anyone could block a person by inviting them: the refusal
-- happens when the invitation is accepted. Existing rows are not changed.

create or replace function app.account_business_id(p_uid uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select o.id
    from public.memberships m
    join public.organizations o on o.id = m.organization_id and o.deleted_at is null
   where m.user_id = p_uid
     and m.status in ('active', 'suspended')
     and o.status <> 'archived'::public.org_status
   order by m.created_at, m.id
   limit 1;
$$;
revoke all on function app.account_business_id(uuid) from public, anon, authenticated;

create or replace function app.enforce_one_business()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status not in ('active', 'suspended') then
    return new;
  end if;
  -- A row that already counted may still be changed (for example suspended): only a row that STARTS counting is checked.
  if tg_op = 'UPDATE'
     and old.status in ('active', 'suspended')
     and old.user_id = new.user_id
     and old.organization_id = new.organization_id then
    return new;
  end if;

  -- Serialises two acceptances by the same person.
  perform pg_advisory_xact_lock(hashtextextended('one-business:' || new.user_id::text, 0));

  if exists (
    select 1
      from public.memberships m
      join public.organizations o on o.id = m.organization_id and o.deleted_at is null
     where m.user_id = new.user_id
       and m.organization_id <> new.organization_id
       and m.status in ('active', 'suspended')
       and o.status <> 'archived'::public.org_status
  ) then
    raise exception 'one_business_per_account' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function app.enforce_one_business() from public, anon, authenticated;

drop trigger if exists enforce_one_business on public.memberships;
create trigger enforce_one_business
  before insert or update of status, user_id, organization_id on public.memberships
  for each row execute function app.enforce_one_business();

create or replace function app.may_apply_for_organization(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_uid is not null and app.account_business_id(p_uid) is null;
$$;
revoke all on function app.may_apply_for_organization(uuid) from public, anon, authenticated;

-- The rule from 20261015090035 (organization type labels as renamed by 20261216090001), minus the "owner of an approved organization" path, and never for an account that
-- already has a business (which also covers an open draft).
create or replace function app.can_create_or_complete_business(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    p_uid is not null
    and app.account_business_id(p_uid) is null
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
        )
      )
    ),
    false
  );
$$;
revoke all on function app.can_create_or_complete_business(uuid) from public, anon, authenticated, service_role;

-- A referral is not an employment. When the referrer already has a business, the referred showroom is still created and
-- the points still awarded, but no sales membership is granted. A referrer who is not a salesperson still reaches app.membership_grant_sales, which
-- refuses the whole approval as before. The function is patched in place (the technique of
-- 20261015090022) so that earlier rewrites of its body are kept; the migration fails if either marker is not there.
do $$
declare
  v_def   text := pg_get_functiondef('public.showroom_referral_approve(uuid,uuid,text,text,text,text)'::regprocedure);
  v_start constant text := 'insert into public.organization_join_requests';
  v_end   constant text := 'where id = v_rid and status <> ''approved'';';
begin
  if position(v_start in v_def) = 0 or position(v_end in v_def) = 0 then
    raise exception 'showroom_referral_approve is not in the expected shape';
  end if;
  v_def := replace(v_def, v_start,
    'if not app.is_sales_persona(v_f.referred_by) or coalesce(app.account_business_id(v_f.referred_by), v_org_id) = v_org_id then'
    || chr(10) || '  ' || v_start);
  v_def := replace(v_def, v_end, v_end || chr(10) || '  end if;');
  execute v_def;
end;
$$;
