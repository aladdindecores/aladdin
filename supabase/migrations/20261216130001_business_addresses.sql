-- ===========================================================================
-- Business addresses: the structured address of each branch of an organization.
--
-- The same address details a person's own address has (governorate, area,
-- street, building, floor, apartment, landmark, map pin), but exactly ONE per
-- branch. The main branch is a branch like any other, so an organization with
-- one branch has one address and an organization with three branches has
-- three. There is no Work / Other kind and no separate organization-level
-- address, and no receiving person: the receiver (name and mobile) belongs to
-- a person's own address only.
--
-- Who edits: a member with org.manage or branch.manage. Who reads: a member
-- who can read that branch (the policy inherits the branches RLS).
--
-- The table is read through RLS (members of the organization only) and written
-- only through the two RPCs below, which re-check membership, capability and
-- the one-per-branch rule in the database.
-- ===========================================================================

create table public.business_addresses (
  id               uuid        primary key,
  organization_id  uuid        not null references public.organizations (id) on delete cascade,
  branch_id        uuid        not null,
  kind             text        not null default 'home',
  nickname         text,
  governorate_key  text        not null,
  area_key         text        not null,
  district         text,
  street           text,
  building         text,
  floor            text,
  apartment        text,
  landmark         text,
  latitude         numeric(9,6),
  longitude        numeric(9,6),
  location_source  text        not null default 'manual',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint fk_business_addresses_branch foreign key (organization_id, branch_id) references public.branches (organization_id, id) on delete cascade,
  constraint ck_business_addr_kind check (kind = 'home'),
  constraint ck_business_addr_source check (location_source in ('manual', 'catalogue', 'device', 'map')),
  constraint ck_business_addr_gov check (governorate_key ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  constraint ck_business_addr_area check (area_key ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  constraint ck_business_addr_text check (
    (street is null or char_length(street) between 3 and 160)
    and (nickname is null or char_length(nickname) between 1 and 40)
    and (district is null or char_length(district) between 1 and 80)
    and (building is null or char_length(building) between 1 and 40)
    and (floor is null or char_length(floor) between 1 and 20)
    and (apartment is null or char_length(apartment) between 1 and 20)
    and (landmark is null or char_length(landmark) between 1 and 120)),
  constraint ck_business_addr_where check (latitude is not null or (street is not null and building is not null and floor is not null and apartment is not null and landmark is not null)),
  constraint ck_business_addr_pin check (
    (latitude is null and longitude is null)
    or (latitude between 21.5 and 31.95 and longitude between 24.5 and 37.0))
);
comment on table public.business_addresses is
  'The structured address of a branch of an organization: exactly one per branch (the main branch included). Members read through RLS; written only by public.business_address_save / business_address_delete.';

create unique index ux_business_addr_branch on public.business_addresses (branch_id);
create index ix_business_addr_org on public.business_addresses (organization_id);

create trigger set_business_addresses_updated_at
  before update on public.business_addresses
  for each row execute function app.set_updated_at();

alter table public.business_addresses enable row level security;
revoke all on public.business_addresses from public, anon, authenticated, service_role;
grant select on public.business_addresses to authenticated;
-- Same branch scope as the branch itself: the subquery runs under the caller's own RLS on public.branches
-- (branches_select_member: org.manage, branch.manage, sales management, or an assigned branch), so a member
-- limited to some branches never reads another branch's address.
create policy business_addresses_select_member on public.business_addresses
  for select to authenticated
  using (
    app.is_org_member(organization_id)
    and exists (select 1 from public.branches b where b.id = branch_id)
  );

-- ---------------------------------------------------------------------------
-- Save (create or update) the address of one branch. The client supplies the
-- id so a retry is idempotent. A branch has one address: a second one is refused.
-- ---------------------------------------------------------------------------
create function public.business_address_save(p_org uuid, p_branch uuid, p_address jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := app.require_verified_caller();
  v_id      uuid;
  v_gov     text;
  v_area    text;
  v_street  text;
  v_source  text;
  v_lat     numeric;
  v_lng     numeric;
  v_exists  public.business_addresses;
  v_has     boolean;
  v_row     public.business_addresses;
  s_nick text; s_dist text; s_bld text; s_flr text; s_apt text; s_lmk text;
begin
  if p_org is null or p_branch is null or p_address is null or jsonb_typeof(p_address) <> 'object' then
    raise exception 'invalid address' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('business-addresses:' || p_org::text, 0));
  perform app._lock_org_actor(p_org, v_uid);
  if not app.is_org_member(p_org) then
    raise exception 'organization not found' using errcode = '22023';
  end if;
  if not exists (select 1 from public.branches b where b.id = p_branch and b.organization_id = p_org and b.deleted_at is null) then
    raise exception 'branch not found' using errcode = '22023';
  end if;
  if not (app.has_capability(p_org, 'org.manage') or app.has_capability(p_org, 'branch.manage')) then
    raise exception 'branch.manage required' using errcode = '42501';
  end if;

  begin
    v_id := (p_address ->> 'id')::uuid;
  exception when others then
    raise exception 'invalid address id' using errcode = '22023';
  end;
  if v_id is null then raise exception 'invalid address id' using errcode = '22023'; end if;

  v_gov    := lower(btrim(coalesce(p_address ->> 'governorate_key', '')));
  v_area   := nullif(lower(btrim(coalesce(p_address ->> 'area_key', ''))), '');
  v_street := nullif(btrim(coalesce(p_address ->> 'street', '')), '');
  v_source := lower(btrim(coalesce(nullif(p_address ->> 'location_source', ''), 'manual')));
  s_nick := nullif(btrim(coalesce(p_address ->> 'nickname', '')), '');
  s_dist := nullif(btrim(coalesce(p_address ->> 'district', '')), '');
  s_bld  := nullif(btrim(coalesce(p_address ->> 'building', '')), '');
  s_flr  := nullif(btrim(coalesce(p_address ->> 'floor', '')), '');
  s_apt  := nullif(btrim(coalesce(p_address ->> 'apartment', '')), '');
  s_lmk  := nullif(btrim(coalesce(p_address ->> 'landmark', '')), '');

  if v_source not in ('manual', 'catalogue', 'device', 'map') then raise exception 'invalid location source' using errcode = '22023'; end if;
  if not exists (select 1 from app.place_governorates g where g.key = v_gov) then raise exception 'unknown governorate' using errcode = '22023'; end if;
  if v_area is not null and not exists (select 1 from app.place_cities c where c.governorate_key = v_gov and c.key = v_area) then
    raise exception 'unknown area' using errcode = '22023';
  end if;
  if v_street is not null and char_length(v_street) not between 3 and 160 then raise exception 'invalid street' using errcode = '22023'; end if;
  if concat_ws(' ', v_street, s_nick, s_dist, s_bld, s_flr, s_apt, s_lmk) ~ '[[:cntrl:]]' then
    raise exception 'invalid characters' using errcode = '22023';
  end if;
  if (s_nick is not null and char_length(s_nick) > 40) or (s_dist is not null and char_length(s_dist) > 80)
     or (s_bld is not null and char_length(s_bld) > 40) or (s_flr is not null and char_length(s_flr) > 20)
     or (s_apt is not null and char_length(s_apt) > 20) or (s_lmk is not null and char_length(s_lmk) > 120) then
    raise exception 'a field is too long' using errcode = '22023';
  end if;

  if nullif(p_address ->> 'latitude', '') is null and nullif(p_address ->> 'longitude', '') is null then
    v_lat := null; v_lng := null;
  else
    begin
      v_lat := (p_address ->> 'latitude')::numeric;
      v_lng := (p_address ->> 'longitude')::numeric;
    exception when others then
      raise exception 'invalid map pin' using errcode = '22023';
    end;
    if v_lat is null or v_lng is null or v_lat not between 21.5 and 31.95 or v_lng not between 24.5 and 37.0 then
      raise exception 'invalid map pin' using errcode = '22023';
    end if;
    v_lat := round(v_lat, 6); v_lng := round(v_lng, 6);
  end if;
  if v_source in ('map', 'device') and v_lat is null then raise exception 'a pin needs coordinates' using errcode = '22023'; end if;
  if v_area is null then raise exception 'area required' using errcode = '22023'; end if;
  if v_lat is null and (v_street is null or s_bld is null or s_flr is null or s_apt is null or s_lmk is null) then
    raise exception 'address details required' using errcode = '22023';
  end if;

  select * into v_exists from public.business_addresses where id = v_id;
  v_has := found;
  if v_has and (v_exists.organization_id <> p_org or v_exists.branch_id <> p_branch) then
    -- another organization's or branch's id: indistinguishable from "cannot save"
    raise exception 'address not available' using errcode = '42501';
  end if;
  -- one address per branch: a second one is refused, not merged
  if not v_has and exists (select 1 from public.business_addresses a where a.branch_id = p_branch) then
    raise exception 'this branch already has an address' using errcode = '54000';
  end if;

  if not v_has then
    insert into public.business_addresses (id, organization_id, branch_id, kind, nickname, governorate_key, area_key, district, street, building,
        floor, apartment, landmark, latitude, longitude, location_source)
    values (v_id, p_org, p_branch, 'home', s_nick, v_gov, v_area, s_dist, v_street, s_bld, s_flr, s_apt, s_lmk, v_lat, v_lng, v_source)
    returning * into v_row;
  else
    update public.business_addresses
       set nickname = s_nick, governorate_key = v_gov, area_key = v_area, district = s_dist, street = v_street,
           building = s_bld, floor = s_flr, apartment = s_apt, landmark = s_lmk, latitude = v_lat, longitude = v_lng,
           location_source = v_source
     where id = v_id
     returning * into v_row;
  end if;
  return to_jsonb(v_row);
end;
$$;
revoke all on function public.business_address_save(uuid, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.business_address_save(uuid, uuid, jsonb) to authenticated;
comment on function public.business_address_save(uuid, uuid, jsonb) is
  'Creates or updates the one address of a branch (org.manage or branch.manage). Same place validation as marketplace_buyer_address_save; no receiving person. A second address for the same branch is refused (54000).';

create function public.business_address_delete(p_org uuid, p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := app.require_verified_caller();
  v_row public.business_addresses;
begin
  if p_org is null or p_id is null then raise exception 'invalid address' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('business-addresses:' || p_org::text, 0));
  perform app._lock_org_actor(p_org, v_uid);
  if not app.is_org_member(p_org) then raise exception 'organization not found' using errcode = '22023'; end if;
  select * into v_row from public.business_addresses where id = p_id and organization_id = p_org;
  if not found then raise exception 'address not available' using errcode = '42501'; end if;
  if not (app.has_capability(p_org, 'org.manage') or app.has_capability(p_org, 'branch.manage')) then
    raise exception 'permission required' using errcode = '42501';
  end if;
  delete from public.business_addresses where id = p_id;
end;
$$;
revoke all on function public.business_address_delete(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.business_address_delete(uuid, uuid) to authenticated;
comment on function public.business_address_delete(uuid, uuid) is
  'Deletes the address of a branch of the caller''s organization (org.manage or branch.manage).';
