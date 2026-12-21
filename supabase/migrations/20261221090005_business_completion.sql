-- migration-policy: destructive-reviewed - rename and re-create of app.profile_completion(uuid) run in one atomic migration, so the name every caller resolves is never missing; accounts that do not manage a business (people, engineers, installers) get the unchanged formula. Residual window: until the new app is promoted, a business owner would receive item keys the old complete-profile card cannot link, so promote the app right after applying.
--
-- A business account gets a completion percentage of its own. Owner decision 2026-12-21: five items, 20% each - the business name
-- (Arabic and English), the logo, a CONFIRMED mobile number, the main branch's address with who receives orders, and at least one
-- activity. Counting the typed-but-unconfirmed number as missing is deliberate: onboarding never asks for a code, so the number is
-- stored as typed and the percentage is what pulls the owner back to confirm it from the profile.
--
-- Which account is a business: someone with an active org.manage membership of a live organization, unless they are an Engineer or an
-- Installer (their completion is their own professional profile). Everyone else keeps the formula they had.
alter function app.profile_completion(uuid) rename to profile_completion_before_business_items;

create function app.profile_completion(p_user_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_persona  text;
  v_org      public.organizations;
  v_missing  text[] := '{}';
  v_done     int := 0;
  v_phone    text;
  v_branch   uuid;
begin
  v_persona := coalesce(app.effective_persona(p_user_id)::text,
                        (select selected_persona::text from public.onboarding_progress where user_id = p_user_id), '');
  if v_persona in ('engineer', 'installer_technician') then
    return app.profile_completion_before_business_items(p_user_id);
  end if;

  select o.* into v_org
    from public.memberships m
    join public.membership_capabilities c on c.membership_id = m.id and c.capability_key = 'org.manage'
    join public.organizations o on o.id = m.organization_id and o.deleted_at is null and o.status <> 'suspended'
   where m.user_id = p_user_id and m.status = 'active'
   order by m.created_at, o.id
   limit 1;
  if v_org.id is null then
    return app.profile_completion_before_business_items(p_user_id);
  end if;

  -- 1. the name, in both languages
  if nullif(btrim(v_org.name_ar), '') is not null and nullif(btrim(v_org.name_en), '') is not null then v_done := v_done + 1;
  else v_missing := array_append(v_missing, 'business_name'); end if;

  -- 2. the logo
  if v_org.logo_media_id is not null then v_done := v_done + 1;
  else v_missing := array_append(v_missing, 'business_logo'); end if;

  -- 3. the mobile number, confirmed
  select coalesce(v_org.contact_phone, k.phone_e164) into v_phone
    from (select 1) d left join public.organization_contacts k on k.organization_id = v_org.id;
  if v_phone is not null and app.organization_phone_is_confirmed(v_org.id, v_phone) then v_done := v_done + 1;
  else v_missing := array_append(v_missing, 'business_phone'); end if;

  -- 4. the main branch (the oldest live one) has an address that names who receives orders
  select b.id into v_branch from public.branches b
   where b.organization_id = v_org.id and b.deleted_at is null order by b.created_at, b.id limit 1;
  if v_branch is not null and exists (
       select 1 from public.business_addresses a
        where a.branch_id = v_branch and a.recipient_first_name is not null and a.recipient_last_name is not null and a.recipient_phone_e164 is not null)
  then v_done := v_done + 1;
  else v_missing := array_append(v_missing, 'business_address'); end if;

  -- 5. at least one activity
  if exists (select 1 from public.organization_activities x where x.organization_id = v_org.id) then v_done := v_done + 1;
  else v_missing := array_append(v_missing, 'organization_activities'); end if;

  return jsonb_build_object(
    'percent', v_done * 20,
    'missing', to_jsonb(v_missing),
    'audience', jsonb_build_object('persona', nullif(v_persona, ''), 'organization_type', v_org.org_type),
    'has_org', true);
end; $$;
revoke all on function app.profile_completion(uuid) from public, anon, authenticated, service_role;
