-- ===========================================================================
-- A business buys to its branch address (one account 1B-2).
--
-- * Who receives an order lives on the branch address: first and last name and a
--   mobile, all three or none. The number must be confirmed by the business.
-- * One helper answers "where does this order go, and may its number be used":
--   the buyer's own address, or a branch address of an active branch of a
--   business the buyer manages. Checkout quote and confirm read only that.
-- * An order keeps business_address_id; address_id stays for personal addresses.
-- * Pickup: the verified sign-in mobile, else the business's confirmed number.
--
-- The checkout functions are patched in place (each search text must match exactly
-- once) because later migrations already patched them. No row is changed.
-- ===========================================================================

alter table public.business_addresses
  add column recipient_first_name text,
  add column recipient_last_name  text,
  add column recipient_phone_e164 text,
  add constraint ck_business_addr_recipient check (
    num_nonnulls(recipient_first_name, recipient_last_name, recipient_phone_e164) in (0, 3)
    and (recipient_first_name is null or (char_length(recipient_first_name) between 1 and 40
         and char_length(recipient_last_name) between 1 and 40 and recipient_phone_e164 ~ '^\+[1-9][0-9]{7,14}$')));
comment on table public.business_addresses is
  'The structured address of a branch of an organization: exactly one per branch (the main branch included), with who receives orders there. Members read through RLS; written only by public.business_address_save / business_address_delete.';

alter table public.marketplace_orders
  add column business_address_id uuid references public.business_addresses (id) on delete set null;
create index ix_mp_orders_business_address on public.marketplace_orders (business_address_id) where business_address_id is not null;

create or replace function public.business_address_save(p_org uuid, p_branch uuid, p_address jsonb)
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
  v_has_recipient boolean;
  s_first text; s_last text; s_phone text;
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

  -- Who receives the order: all three or none. A caller that sends none of the keys keeps what is stored.
  v_has_recipient := p_address ?| array['recipient_first_name', 'recipient_last_name', 'recipient_phone_e164'];
  s_first := nullif(btrim(coalesce(p_address ->> 'recipient_first_name', '')), '');
  s_last  := nullif(btrim(coalesce(p_address ->> 'recipient_last_name', '')), '');
  s_phone := nullif(btrim(coalesce(p_address ->> 'recipient_phone_e164', '')), '');
  if num_nonnulls(s_first, s_last, s_phone) not in (0, 3) then
    raise exception 'recipient is incomplete' using errcode = '22023';
  end if;
  if s_first is not null and (char_length(s_first) > 40 or char_length(s_last) > 40
     or concat(s_first, s_last) ~ '[[:cntrl:]]' or s_phone !~ '^\+[1-9][0-9]{7,14}$') then
    raise exception 'invalid recipient' using errcode = '22023';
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
        floor, apartment, landmark, latitude, longitude, location_source, recipient_first_name, recipient_last_name, recipient_phone_e164)
    values (v_id, p_org, p_branch, 'home', s_nick, v_gov, v_area, s_dist, v_street, s_bld, s_flr, s_apt, s_lmk, v_lat, v_lng, v_source, s_first, s_last, s_phone)
    returning * into v_row;
  else
    update public.business_addresses
       set nickname = s_nick, governorate_key = v_gov, area_key = v_area, district = s_dist, street = v_street,
           building = s_bld, floor = s_flr, apartment = s_apt, landmark = s_lmk, latitude = v_lat, longitude = v_lng,
           location_source = v_source,
           recipient_first_name = case when v_has_recipient then s_first else recipient_first_name end,
           recipient_last_name  = case when v_has_recipient then s_last else recipient_last_name end,
           recipient_phone_e164 = case when v_has_recipient then s_phone else recipient_phone_e164 end
     where id = v_id
     returning * into v_row;
  end if;
  return to_jsonb(v_row);
end;
$$;

comment on function public.business_address_save(uuid, uuid, jsonb) is
  'Creates or updates the one address of a branch (org.manage or branch.manage), with who receives orders there. Same place validation as marketplace_buyer_address_save. A second address for the same branch is refused (54000).';

create function app.marketplace_checkout_destination(p_buyer uuid, p_address_id uuid)
returns table (source text, id uuid, kind text, nickname text, governorate_key text, area_key text, district text, street text,
  building text, floor text, apartment text, landmark text, latitude numeric, longitude numeric, location_source text,
  recipient_name text, recipient_phone text, phone_ok boolean)
language sql stable security definer set search_path = '' as $$
  select 'personal'::text, a.id, a.kind, a.nickname, a.governorate_key, a.area_key, a.district, a.street, a.building, a.floor,
         a.apartment, a.landmark, a.latitude, a.longitude, a.location_source,
         left(btrim(a.recipient_first_name || ' ' || a.recipient_last_name), 100), a.recipient_phone_e164,
         app.marketplace_buyer_phone_is_verified(p_buyer, a.recipient_phone_e164)
    from public.marketplace_buyer_addresses a
   where a.id = p_address_id and a.user_id = p_buyer
  union all
  select 'business'::text, b.id, b.kind, b.nickname, b.governorate_key, b.area_key, b.district, b.street, b.building, b.floor,
         b.apartment, b.landmark, b.latitude, b.longitude, b.location_source,
         nullif(left(btrim(concat_ws(' ', b.recipient_first_name, b.recipient_last_name)), 100), ''), b.recipient_phone_e164,
         b.recipient_phone_e164 is not null and app.organization_phone_is_confirmed(b.organization_id, b.recipient_phone_e164)
    from public.business_addresses b
    join public.branches br on br.id = b.branch_id and br.deleted_at is null and br.is_active
   where b.id = p_address_id and app.user_manages_organization(p_buyer, b.organization_id)
  limit 1;
$$;
revoke all on function app.marketplace_checkout_destination(uuid, uuid) from public, anon, authenticated, service_role;

create function pg_temp.patch_checkout_once(p_signature text, p_old text, p_new text)
returns void language plpgsql as $f$
declare
  v_def   text := replace(pg_get_functiondef(p_signature::regprocedure), chr(13), '');
  v_count integer;
begin
  v_count := (char_length(v_def) - char_length(replace(v_def, p_old, ''))) / char_length(p_old);
  if v_count <> 1 then
    raise exception 'checkout patch: % expected exactly one match, found % for %', p_signature, v_count, p_old;
  end if;
  execute replace(v_def, p_old, p_new);
end;
$f$;

select pg_temp.patch_checkout_once('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  $p$a          public.marketplace_buyer_addresses;$p$,
  $p$a          record;$p$);

select pg_temp.patch_checkout_once('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  $p$select * into prof from public.profiles where user_id = p_buyer and deleted_at is null;$p$,
  $p$select * into prof from public.profiles where user_id = p_buyer and deleted_at is null;
  select * into a from app.marketplace_checkout_destination(p_buyer, case when p_fulfilment = 'delivery' then p_address_id end);$p$);

select pg_temp.patch_checkout_once('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  $p$select * into a from public.marketplace_buyer_addresses where id = p_address_id and user_id = p_buyer;$p$,
  $p$null;$p$);

select pg_temp.patch_checkout_once('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  $p$v_recip_name := left(btrim(a.recipient_first_name || ' ' || a.recipient_last_name), 100);$p$,
  $p$v_recip_name := a.recipient_name;$p$);

select pg_temp.patch_checkout_once('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  $p$v_recip_phone := a.recipient_phone_e164;$p$,
  $p$v_recip_phone := a.recipient_phone;$p$);

select pg_temp.patch_checkout_once('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  $p$if not app.marketplace_buyer_phone_is_verified(p_buyer, a.recipient_phone_e164) then$p$,
  $p$if a.recipient_phone is null then
        v_missing := array_append(v_missing, 'recipient_missing');
      elsif not a.phone_ok then$p$);

select pg_temp.patch_checkout_once('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  $p$if prof.phone_e164 is null or prof.phone_verified_at is null then v_missing := array_append(v_missing, 'phone_unverified'); end if;$p$,
  $p$if prof.phone_e164 is null or prof.phone_verified_at is null then
      -- a business without a verified sign-in mobile picks up with its own confirmed number
      select left(o.name, 100), o.contact_phone into v_recip_name, v_recip_phone
        from public.memberships m
        join public.organizations o on o.id = m.organization_id
       where m.user_id = p_buyer and m.status = 'active' and app.user_manages_organization(p_buyer, o.id)
         and o.contact_phone is not null and app.organization_phone_is_confirmed(o.id, o.contact_phone)
       order by o.created_at, o.id limit 1;
      if not found then
        v_recip_name := left(prof.display_name, 100);
        v_recip_phone := prof.phone_e164;
        v_missing := array_append(v_missing, 'phone_unverified');
      end if;
    end if;$p$);

select pg_temp.patch_checkout_once('public.marketplace_checkout_confirm(uuid, text, text, text)',
  $p$a         public.marketplace_buyer_addresses;$p$,
  $p$a         record;$p$);

select pg_temp.patch_checkout_once('public.marketplace_checkout_confirm(uuid, text, text, text)',
  $p$v_estimate := q -> 'delivery' -> 'estimate';$p$,
  $p$v_estimate := q -> 'delivery' -> 'estimate';
  select * into a from app.marketplace_checkout_destination(v_uid, case when s.fulfilment = 'delivery' then s.address_id end);$p$);

select pg_temp.patch_checkout_once('public.marketplace_checkout_confirm(uuid, text, text, text)',
  $p$select * into a from public.marketplace_buyer_addresses where id = s.address_id and user_id = v_uid;$p$,
  $p$null;$p$);

select pg_temp.patch_checkout_once('public.marketplace_checkout_confirm(uuid, text, text, text)',
  $p$checkout_session_id, address_id, address_snapshot,$p$,
  $p$checkout_session_id, business_address_id, address_id, address_snapshot,$p$);

select pg_temp.patch_checkout_once('public.marketplace_checkout_confirm(uuid, text, text, text)',
  $p$s.id, a.id, v_snapshot,$p$,
  $p$s.id, case when a.source = 'business' then a.id end, case when a.source = 'personal' then a.id end, v_snapshot,$p$);
