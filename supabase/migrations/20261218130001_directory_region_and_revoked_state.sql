-- ===========================================================================
-- 1. Region of an approved organization, for the Network pages' region filter.
--    organization_public_directory keeps its shape; the region is a SEPARATE view over the same approved set:
--    the governorate and city of the organization's main branch (the oldest active one: the rule the workspace
--    menu and app.showroom_primary_branch use). Keys only; never an address, phone or branch name.
-- 2. The Admin user list and detail must not read a taken-back verification as "verified": a latest verification
--    that is 'revoked' means unverified, whatever the users.is_verified fallback says.
-- ===========================================================================

create or replace function app._organization_public_location()
returns table (id uuid, governorate_key text, city_key text)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, mb.governorate_key, mb.city_key
  from app._organization_public_directory() d
  left join lateral (
    select b.governorate_key, b.city_key
      from public.branches b
     where b.organization_id = d.id and b.deleted_at is null and b.is_active
     order by b.created_at, b.id
     limit 1
  ) mb on true;
$$;
comment on function app._organization_public_location() is
  'Internal SECURITY DEFINER reader behind public.organization_public_location: governorate and city KEYS of the main branch of each approved organization. Nothing else.';
revoke execute on function app._organization_public_location() from public;
grant execute on function app._organization_public_location() to anon, authenticated, service_role;

create view public.organization_public_location
  with (security_invoker = true) as
  select id, governorate_key, city_key from app._organization_public_location();
comment on view public.organization_public_location is
  'Region (governorate and city keys of the main branch) of the organizations in organization_public_directory, for region filters.';
revoke all on public.organization_public_location from anon, authenticated, service_role;
grant select on public.organization_public_location to anon, authenticated, service_role;

create or replace function app.admin_user_verification_state(p_is_verified boolean, p_latest public.verification_status)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_latest = 'rejected' then 'rejected'
    when p_latest = 'revoked' then 'unverified'
    when p_latest = 'approved' or p_is_verified then 'verified'
    when p_latest in ('submitted', 'under_review') then 'pending'
    else 'unverified'
  end
$$;
