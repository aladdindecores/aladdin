-- One account, one business record (spec 2026-12-20, plan 1B-1).
--
--   1. A business has an Arabic and an English name. The one name typed at sign-up or onboarding is filed under the
--      language it is written in (any Arabic letter means Arabic); the other stays empty until the owner writes it.
--   2. organization_name_set: the owner's write path for both names while the business is not verified.
--   3. my_account_basics: the owned business's contact number answers "every account gives a phone number", so the
--      number is asked once. It is never copied to profiles.phone_e164, which is a sign-in identifier.
--
-- Additive. No row is changed.

-- 1. filing by language --------------------------------------------------------------------------------------
create or replace function app.file_organization_name()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_arabic     boolean := new.name ~ '[\u0621-\u064A]';
  v_mirrored   boolean;
  v_ar_written boolean;
  v_en_written boolean;
begin
  if tg_op = 'INSERT' then
    if new.name_ar is null and new.name_en is null then
      if v_arabic then new.name_ar := new.name; else new.name_en := new.name; end if;
    end if;
  elsif new.name is distinct from old.name then
    -- A language column that only mirrored the old name follows it. One the writer set, or a real
    -- translation, is left alone.
    v_mirrored := coalesce(old.name_ar = old.name, false) or coalesce(old.name_en = old.name, false);
    v_ar_written := new.name_ar is distinct from old.name_ar;
    v_en_written := new.name_en is distinct from old.name_en;
    if not v_ar_written and old.name_ar = old.name then new.name_ar := null; end if;
    if not v_en_written and old.name_en = old.name then new.name_en := null; end if;
    if v_mirrored and v_arabic and not v_ar_written and new.name_ar is null then new.name_ar := new.name; end if;
    if v_mirrored and not v_arabic and not v_en_written and new.name_en is null then new.name_en := new.name; end if;
  end if;
  return new;
end;
$$;
revoke all on function app.file_organization_name() from public, anon, authenticated, service_role;

create trigger organizations_name_language
  before insert or update of name on public.organizations
  for each row execute function app.file_organization_name();

-- 2. the owner's write path ----------------------------------------------------------------------------------
select app.audit_actions_add(array['organization.name_changed']);

create or replace function public.organization_name_set(p_org_id uuid, p_name_ar text, p_name_en text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ar  text := nullif(btrim(coalesce(p_name_ar, '')), '');
  v_en  text := nullif(btrim(coalesce(p_name_en, '')), '');
  v_org public.organizations;
  v_name text;
  v_uid  uuid := app.require_verified_caller();
begin
  if p_org_id is null then
    raise exception 'organization id is required' using errcode = '22023';
  end if;
  perform app._lock_org_actor(p_org_id, v_uid);
  if not app.is_org_member(p_org_id) then
    raise exception 'not a member of this organization' using errcode = '42501';
  end if;
  if not app.has_capability(p_org_id, 'org.manage') then
    raise exception 'org.manage required' using errcode = '42501';
  end if;
  if v_ar is null and v_en is null then
    raise exception 'a business name is required' using errcode = '22023';
  end if;
  if char_length(coalesce(v_ar, v_en)) not between 2 and 120 or char_length(coalesce(v_en, v_ar)) not between 2 and 120 then
    raise exception 'organization name must be 2..120 characters' using errcode = '22023';
  end if;

  select * into v_org from public.organizations where id = p_org_id and deleted_at is null for update;
  if not found then
    raise exception 'organization not found' using errcode = '22023';
  end if;
  if v_org.is_verified or v_org.status = 'active' then
    raise exception 'a verified organization name changes only through an identity change request'
      using errcode = '22023', hint = 'identity_change_requires_review';
  end if;

  -- The base name stays in the language it was already in, when that language still has a value.
  v_name := case when v_org.name ~ '[\u0621-\u064A]' then coalesce(v_ar, v_en) else coalesce(v_en, v_ar) end;

  update public.organizations set name = v_name, name_ar = v_ar, name_en = v_en where id = p_org_id;
  perform app.record_audit_event('organization.name_changed', 'organization', p_org_id, p_org_id, '{}'::jsonb);
end;
$$;
revoke all on function public.organization_name_set(uuid, text, text) from public, anon, service_role;
grant execute on function public.organization_name_set(uuid, text, text) to authenticated;

comment on function public.organization_name_set(uuid, text, text) is
  'Sets the Arabic and English names of an unverified organization (org.manage; at least one, each 2..120). The base name follows the language it was in. Verified or active organizations use organization_identity_change_request.';

-- the older name writer: a verified business saving only its timezone -----------------------------------------
create or replace function public.organization_update_i18n(
  p_org_id uuid, p_name_ar text, p_name_en text, p_timezone text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name_ar  text := nullif(trim(p_name_ar), '');
  v_name_en  text := nullif(trim(p_name_en), '');
  v_timezone text := nullif(trim(p_timezone), '');
  v_org      public.organizations;
begin
  if p_org_id is null then
    raise exception 'organization id is required' using errcode = '22023';
  end if;
  if not app.is_org_member(p_org_id) then
    raise exception 'not a member of this organization' using errcode = '42501';
  end if;
  if not app.has_capability(p_org_id, 'org.manage') then
    raise exception 'org.manage required' using errcode = '42501';
  end if;

  select * into v_org from public.organizations where id = p_org_id and deleted_at is null for update;
  if not found then
    raise exception 'organization not found' using errcode = '22023';
  end if;

  -- No names sent to a verified business means "leave them": only the other fields are being saved.
  if (v_org.is_verified or v_org.status = 'active') and v_name_ar is null and v_name_en is null then
    v_name_ar := v_org.name_ar;
    v_name_en := v_org.name_en;
  end if;

  if (v_org.is_verified or v_org.status = 'active')
     and (v_name_ar is distinct from v_org.name_ar or v_name_en is distinct from v_org.name_en) then
    raise exception 'a verified organization name changes only through an identity change request'
      using errcode = '22023', hint = 'identity_change_requires_review';
  end if;

  update public.organizations
     set name_ar = v_name_ar,
         name_en = v_name_en,
         timezone = v_timezone
   where id = p_org_id;
end;
$$;

-- an approved rename: the old name never stays behind in the other language ------------------------------------
create or replace function app._apply_identity_change(p_v public.verifications)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org public.organizations;
  v_p   jsonb := p_v.metadata -> 'proposed';
  v_ar  text;
  v_en  text;
  v_name text;
begin
  select * into v_org from public.organizations where id = p_v.organization_id for update;
  if not found or v_org.deleted_at is not null then
    raise exception 'organization not found' using errcode = '23503';
  end if;
  if v_org.status <> 'active' then
    raise exception 'only an active organization can change its verified identity' using errcode = '22023';
  end if;
  -- org_type is deliberately absent: a business type never changes through this workflow
  if v_p ? 'name' or not (v_p ? 'name_ar' or v_p ? 'name_en') then
    update public.organizations
       set name    = case when v_p ? 'name'    then v_p ->> 'name'    else name end,
           name_ar = case when v_p ? 'name_ar' then v_p ->> 'name_ar'
                          when v_p ? 'name' then case when v_p ->> 'name' ~ '[\u0621-\u064A]' then v_p ->> 'name' end
                          else name_ar end,
           name_en = case when v_p ? 'name_en' then v_p ->> 'name_en'
                          when v_p ? 'name' then case when v_p ->> 'name' !~ '[\u0621-\u064A]' then v_p ->> 'name' end
                          else name_en end,
           slug    = case when v_p ? 'slug'    then v_p ->> 'slug'    else slug end
     where id = v_org.id;
  else
    -- Only the two names were asked for: the base name follows them, staying in its language when it can.
    v_ar := case when v_p ? 'name_ar' then v_p ->> 'name_ar'
                 else coalesce(v_org.name_ar, case when v_org.name_en is null and v_org.name ~ '[\u0621-\u064A]' then v_org.name end) end;
    v_en := case when v_p ? 'name_en' then v_p ->> 'name_en'
                 else coalesce(v_org.name_en, case when v_org.name_ar is null and v_org.name !~ '[\u0621-\u064A]' then v_org.name end) end;
    v_name := case when v_org.name ~ '[\u0621-\u064A]' then coalesce(v_ar, v_en) else coalesce(v_en, v_ar) end;
    -- Two statements: the filing trigger runs with the base name, then both names are stored exactly as asked.
    update public.organizations
       set name = coalesce(v_name, name),
           slug = case when v_p ? 'slug' then v_p ->> 'slug' else slug end
     where id = v_org.id;
    update public.organizations set name_ar = v_ar, name_en = v_en where id = v_org.id;
  end if;
  perform app.record_audit_event('organization.identity_changed', 'organization', v_org.id, v_org.id,
    jsonb_build_object('verification_id', p_v.id, 'reviewer_id', p_v.reviewer_id,
                       'previous', p_v.metadata -> 'previous', 'proposed', v_p));
end;
$$;

-- a change request never empties both names -------------------------------------------------------------
create or replace function public.organization_identity_change_request(
  p_org_id  uuid,
  p_name    text default null,
  p_name_ar text default null,
  p_name_en text default null,
  p_slug    text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := app.require_verified_caller();
  v_org      public.organizations;
  v_open     public.verifications;
  v_proposed jsonb := '{}'::jsonb;
  v_previous jsonb := '{}'::jsonb;
  v_val      text;
  v_id       uuid;
begin
  if p_org_id is null then
    raise exception 'organization id is required' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('org-identity:' || p_org_id::text, 0));

  perform app._lock_org_actor(p_org_id, v_uid);
  select * into v_org from public.organizations where id = p_org_id and deleted_at is null for update;
  if not found or not app.has_capability(p_org_id, 'org.manage') then
    raise exception 'organization not found' using errcode = '42501';
  end if;
  if not (v_org.is_verified or v_org.status = 'active') then
    raise exception 'an organization that is not approved edits its identity through its application'
      using errcode = '22023', hint = 'not_verified';
  end if;
  if v_org.status <> 'active' then
    raise exception 'only an active organization can request an identity change'
      using errcode = '22023', hint = 'not_active';
  end if;

  -- A business has an Arabic and an English name; a request may empty one of them, never both.
  if p_name is null and (p_name_ar is not null or p_name_en is not null) then
    if nullif(btrim(coalesce(p_name_ar, v_org.name_ar, '')), '') is null
       and nullif(btrim(coalesce(p_name_en, v_org.name_en, '')), '') is null then
      raise exception 'a business name is required' using errcode = '22023', hint = 'invalid_name';
    end if;
    if char_length(btrim(p_name_ar)) = 1 or char_length(btrim(p_name_en)) = 1 then
      raise exception 'organization name must be 2..120 characters' using errcode = '22023', hint = 'invalid_name';
    end if;
  end if;

  if p_name is not null then
    v_val := btrim(p_name);
    if char_length(v_val) < 2 or char_length(v_val) > 120 then
      raise exception 'organization name must be 2..120 characters' using errcode = '22023', hint = 'invalid_name';
    end if;
    if v_val is distinct from v_org.name then
      v_proposed := v_proposed || jsonb_build_object('name', v_val);
      v_previous := v_previous || jsonb_build_object('name', v_org.name);
    end if;
  end if;
  if p_name_ar is not null then
    v_val := nullif(btrim(p_name_ar), '');
    if v_val is not null and char_length(v_val) > 120 then
      raise exception 'Arabic name must be at most 120 characters' using errcode = '22023', hint = 'invalid_name';
    end if;
    if v_val is distinct from v_org.name_ar then
      v_proposed := v_proposed || jsonb_build_object('name_ar', v_val);
      v_previous := v_previous || jsonb_build_object('name_ar', v_org.name_ar);
    end if;
  end if;
  if p_name_en is not null then
    v_val := nullif(btrim(p_name_en), '');
    if v_val is not null and char_length(v_val) > 120 then
      raise exception 'English name must be at most 120 characters' using errcode = '22023', hint = 'invalid_name';
    end if;
    if v_val is distinct from v_org.name_en then
      v_proposed := v_proposed || jsonb_build_object('name_en', v_val);
      v_previous := v_previous || jsonb_build_object('name_en', v_org.name_en);
    end if;
  end if;
  if p_slug is not null then
    v_val := lower(btrim(p_slug));
    if v_val !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(v_val) > 80 then
      raise exception 'invalid public address' using errcode = '22023', hint = 'invalid_slug';
    end if;
    if v_val is distinct from v_org.slug then
      if exists (select 1 from public.organizations o where o.slug = v_val and o.id <> p_org_id) then
        raise exception 'that public address is already taken' using errcode = '23505', hint = 'slug_taken';
      end if;
      v_proposed := v_proposed || jsonb_build_object('slug', v_val);
      v_previous := v_previous || jsonb_build_object('slug', v_org.slug);
    end if;
  end if;

  if v_proposed = '{}'::jsonb then
    raise exception 'nothing to change' using errcode = '22023', hint = 'no_changes';
  end if;

  select * into v_open from public.verifications v
   where v.verification_type = 'organization_identity' and v.organization_id = p_org_id
     and v.status in ('draft', 'submitted', 'under_review', 'needs_more_info')
   for update;
  if found then
    if v_open.status in ('submitted', 'under_review') then
      raise exception 'an identity change is already awaiting a decision'
        using errcode = '22023', hint = 'change_pending';
    end if;
    -- needs changes: the new request supersedes it (the old record and its reason are kept)
    update public.verifications set status = 'cancelled', decided_at = now() where id = v_open.id;
  end if;

  insert into public.verifications (subject_type, organization_id, verification_type, status, submitted_at, metadata)
  values ('organization', p_org_id, 'organization_identity', 'submitted', clock_timestamp(),
          jsonb_build_object('previous', v_previous, 'proposed', v_proposed, 'requested_by', v_uid))
  returning id into v_id;

  perform app.record_audit_event('organization.identity_change_requested', 'verification', v_id, p_org_id,
    jsonb_build_object('requested_by', v_uid, 'previous', v_previous, 'proposed', v_proposed));
  return v_id;
end;
$$;

-- 3. one phone per business account --------------------------------------------------------------------------
create or replace function public.my_account_basics()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_kind   text;
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  v_kind := coalesce(app.account_specialty_kind(v_uid), 'none');

  select jsonb_build_object(
    'phone', coalesce(p.phone_e164, (
      -- A business account gives its number on the business, not on a person.
      select o.contact_phone
      from public.memberships m
      join public.membership_capabilities c on c.membership_id = m.id and c.capability_key = 'org.manage'
      join public.organizations o on o.id = m.organization_id and o.deleted_at is null
      where m.user_id = v_uid and m.status = 'active' and o.contact_phone is not null
      order by m.created_at, m.id
      limit 1)),
    'governorate', coalesce(p.governorate_key, sa.governorate_key, b.governorate_key),
    'city', case when p.governorate_key is not null then p.city_key
                 when sa.governorate_key is not null then sa.city_key
                 else b.city_key end,
    'cityCustom', case when p.governorate_key is not null then p.city_custom_name
                       when sa.governorate_key is not null then null
                       else b.city_custom_name end,
    'specialtyKind', v_kind,
    'specialties', case v_kind
      when 'trades' then coalesce((
        select jsonb_agg(t.key order by ut.is_primary desc, t.sort_order, t.key)
        from public.user_trades ut
        join public.trades t on t.id = ut.trade_id and t.is_active
        where ut.user_id = v_uid
      ), '[]'::jsonb)
      when 'none' then '[]'::jsonb
      else coalesce((
        select jsonb_agg(a.key order by a.sort_order, a.key)
        from public.user_activities ua
        join public.activities a on a.id = ua.activity_id and a.is_active and a.persona_type::text = v_kind
        where ua.user_id = v_uid
      ), '[]'::jsonb)
    end
  )
  into v_result
  from public.profiles p
  left join lateral (
    -- A professional's declared base: the primary service-area governorate and
    -- the first town they listed inside it.
    select g.governorate_key, (
      select c.city_key from public.user_service_areas c
       where c.user_id = v_uid and c.governorate_key = g.governorate_key and c.city_key is not null
       order by c.created_at, c.id limit 1) as city_key
    from public.user_service_areas g
    where g.user_id = v_uid and g.is_primary
  ) sa on true
  left join lateral (
    -- OWNERS only: the assigned (primary) branch of the oldest organization the
    -- caller manages. An employee's employer branch never counts.
    select br.governorate_key, br.city_key, br.city_custom_name
    from public.memberships m
    join public.membership_capabilities c on c.membership_id = m.id and c.capability_key = 'org.manage'
    join public.branches br on br.id = m.primary_branch_id and br.deleted_at is null
    where m.user_id = v_uid and m.status = 'active' and br.governorate_key is not null
    order by m.created_at, m.id
    limit 1
  ) b on true
  where p.user_id = v_uid and p.deleted_at is null;

  return v_result;
end;
$$;

comment on function public.my_account_basics() is
  'The caller''s onboarding basics (ADR-0026): phone (profile, else the contact number of the oldest organization the caller owns via org.manage), location (profile, else the primary service area with a town in it, else the assigned branch of the oldest organization the caller owns), specialtyKind and the active keys of that list. Null when the caller has no profile.';

revoke execute on function public.my_account_basics() from public, anon, service_role;
grant  execute on function public.my_account_basics() to authenticated;
