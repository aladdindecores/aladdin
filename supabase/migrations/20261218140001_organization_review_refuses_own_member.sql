-- An Administrator never reviews an organization they belong to.
-- admin_organization_approval_set and admin_organization_verification_revoke (20261218120001) only checked the
-- organizations.verify capability: an Administrator who is also a member of an organization could approve it, take its
-- approval back or revoke its badge. Both now refuse with 42501 when the caller is a member (the rule the verification
-- review RPCs follow). Same signatures, same grants; only the two bodies change.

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
