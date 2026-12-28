-- Marketplace delivery price list (ADR-0046, stage 2): one versioned document, and the switch for central payment.
--
-- WHAT
--   1. marketplace_platform_settings.central_payment_enabled, OFF. While it is off nothing reads the price list.
--   2. Permissions marketplace_delivery.view and .review (Administrator and higher) and .manage (Super Admin).
--   3. marketplace_delivery_price_versions: every save is a new numbered, immutable version with a reason.
--   4. Two questions every later function asks: which prices apply to a place, and which size an order is.
--
-- THE GATE is the database: no client role holds a grant on the table or on any app function here.

-- ---------------------------------------------------------------------------
-- 1. The switch
-- ---------------------------------------------------------------------------
alter table public.marketplace_platform_settings add column central_payment_enabled boolean not null default false;
comment on column public.marketplace_platform_settings.central_payment_enabled is
  'On: delivery is priced from marketplace_delivery_price_versions (ADR-0046). Off: from each showroom''s own places, as before.';

create or replace function app.marketplace_central_payment_on()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select s.central_payment_enabled from public.marketplace_platform_settings s limit 1), false);
$$;

-- ---------------------------------------------------------------------------
-- 2. Permissions
-- ---------------------------------------------------------------------------
insert into public.admin_permissions (key, resource, action, description, sort_order) values
  ('marketplace_delivery.view', 'marketplace_delivery', 'view',
   'See the Marketplace delivery prices, their history and the showrooms'' own prices (Administrator and higher).', 120),
  ('marketplace_delivery.review', 'marketplace_delivery', 'review',
   'Decide showroom self-delivery requests and showroom delivery prices (Administrator and higher).', 121),
  ('marketplace_delivery.manage', 'marketplace_delivery', 'manage',
   'Change the Marketplace delivery prices (Super Admin only).', 122)
on conflict (key) do nothing;

insert into public.admin_role_permissions (role_id, permission_key, is_locked)
select r.id, p.key, true
  from public.admin_roles r
  join (values ('super_admin', 'marketplace_delivery.view'), ('super_admin', 'marketplace_delivery.review'),
               ('super_admin', 'marketplace_delivery.manage'), ('administrator', 'marketplace_delivery.view'),
               ('administrator', 'marketplace_delivery.review')) as p(role, key) on p.role = r.key
on conflict (role_id, permission_key) do nothing;

-- ---------------------------------------------------------------------------
-- 3. The versions
-- ---------------------------------------------------------------------------
create table public.marketplace_delivery_price_versions (
  version    integer     primary key,
  settings   jsonb       not null,
  reason     text        not null,
  created_by uuid,
  created_at timestamptz not null default now(),
  constraint ck_mp_delivery_price_version check (version >= 1),
  constraint ck_mp_delivery_price_reason check (char_length(btrim(reason)) between 3 and 500)
);
comment on table public.marketplace_delivery_price_versions is
  'Marketplace delivery prices, one immutable row per save; the highest version is in force. created_by carries no foreign key: audit outlives accounts.';

create trigger marketplace_delivery_price_append_only
  before update or delete on public.marketplace_delivery_price_versions
  for each row execute function app.site_content_append_only();
alter table public.marketplace_delivery_price_versions enable row level security;
revoke all on public.marketplace_delivery_price_versions from public, anon, authenticated, service_role;

create or replace function app.marketplace_whole_number(p jsonb, p_min integer, p_max integer)
returns boolean language plpgsql immutable set search_path = '' as $$
begin
  -- the type first: a cast of anything else would be a cast error, not a named refusal
  if p is null or jsonb_typeof(p) <> 'number' then
    return false;
  end if;
  return (p #>> '{}')::numeric between p_min and p_max and (p #>> '{}')::numeric = trunc((p #>> '{}')::numeric);
end;
$$;

-- The days and the three price pairs of a zone, or of a place with its own prices. Returns the first wrong field.
create or replace function app.marketplace_delivery_row_error(p jsonb, p_fast boolean)
returns text language plpgsql immutable set search_path = '' as $$
declare
  v_size text;
  v      jsonb;
begin
  v := p -> 'days';
  if v is null or jsonb_typeof(v) <> 'array' or jsonb_array_length(v) <> 2
     or not app.marketplace_whole_number(v -> 0, 0, 30) or not app.marketplace_whole_number(v -> 1, 0, 30)
     or (v ->> 0)::numeric > (v ->> 1)::numeric then
    return 'days';
  end if;
  foreach v_size in array array['light', 'medium', 'heavy'] loop
    v := p -> v_size;
    if v is null or jsonb_typeof(v) <> 'array' or jsonb_array_length(v) <> 2
       or not app.marketplace_whole_number(v -> 0, 0, 20000) or not app.marketplace_whole_number(v -> 1, 0, 20000)
       or (p_fast and (v ->> 1)::numeric < (v ->> 0)::numeric) then
      return v_size;
    end if;
  end loop;
  return null;
end;
$$;

-- The whole document. The same rules are in frontend/src/lib/marketplace/delivery-prices.ts: change both together.
-- The message ends with the path of the first wrong value, so the page can point at it.
create or replace function app.marketplace_delivery_prices_check(p jsonb)
returns void language plpgsql stable security definer set search_path = '' as $$
declare
  c_keys constant text[] := array['zones', 'governorates', 'places', 'types', 'fast_enabled', 'fast_by', 'seller_offers',
                                  'platform_offer', 'allow_percent', 'approve_percent'];
  c_zones constant text[] := array['z1', 'z2', 'z3'];
  c_row constant text[] := array['days', 'light', 'medium', 'heavy'];
  v_bad  text;
  v_key  text;
  v      jsonb;
  v_fast boolean;
  v_date date;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'invalid delivery prices: document' using errcode = '22023';
  end if;
  select k into v_bad from jsonb_object_keys(p) k where k <> all (c_keys) order by k limit 1;
  if v_bad is null then
    select k into v_bad from unnest(c_keys) k where not p ? k order by k limit 1;
  end if;
  if v_bad is null then
    select k into v_bad from unnest(array['fast_enabled', 'seller_offers']) k where jsonb_typeof(p -> k) <> 'boolean' limit 1;
  end if;
  if v_bad is null then
    select k into v_bad from unnest(array['zones', 'governorates', 'places', 'types', 'platform_offer']) k where jsonb_typeof(p -> k) <> 'object' limit 1;
  end if;
  if v_bad is null and not '["aladdin", "all"]'::jsonb @> (p -> 'fast_by') then v_bad := 'fast_by'; end if;
  if v_bad is null and not app.marketplace_whole_number(p -> 'allow_percent', 0, 500) then v_bad := 'allow_percent'; end if;
  if v_bad is null and (not app.marketplace_whole_number(p -> 'approve_percent', 0, 500)
                        or (p ->> 'approve_percent')::numeric < (p ->> 'allow_percent')::numeric) then
    v_bad := 'approve_percent';
  end if;
  if v_bad is not null then
    raise exception 'invalid delivery prices: %', v_bad using errcode = '22023';
  end if;
  v_fast := (p ->> 'fast_enabled')::boolean;

  -- zones
  select 'zones.' || k into v_bad from jsonb_object_keys(p -> 'zones') k where k <> all (c_zones) order by k limit 1;
  if v_bad is null then
    foreach v_key in array c_zones loop
      v := p -> 'zones' -> v_key;
      if v is null or jsonb_typeof(v) <> 'object' then v_bad := 'zones.' || v_key; exit; end if;
      if jsonb_typeof(v -> 'on') is distinct from 'boolean' then v_bad := 'zones.' || v_key || '.on'; exit; end if;
      select 'zones.' || v_key || '.' || k into v_bad from jsonb_object_keys(v) k where k <> all (c_row || 'on'::text) order by k limit 1;
      v_bad := coalesce(v_bad, 'zones.' || v_key || '.' || app.marketplace_delivery_row_error(v, v_fast));
      exit when v_bad is not null;
    end loop;
  end if;

  -- every governorate of the place catalogue belongs to one zone
  if v_bad is null then
    select 'governorates.' || coalesce(g.key, e.key) into v_bad
      from (select distinct c.key from app.place_governorates c) g
      full join jsonb_each(p -> 'governorates') e on e.key = g.key
     where g.key is null or e.key is null or not to_jsonb(c_zones) @> e.value
     order by 1 limit 1;
  end if;

  -- a place has exactly one of: another zone, its own prices, or "not delivered"
  if v_bad is null then
    if (select count(*) from jsonb_object_keys(p -> 'places')) > 300 then
      v_bad := 'places';
    end if;
  end if;
  if v_bad is null then
    for v_key, v in select e.key, e.value from jsonb_each(p -> 'places') e order by e.key loop
      if not exists (select 1 from app.place_cities c where c.governorate_key = split_part(v_key, '/', 1) and c.key = split_part(v_key, '/', 2)
                        and v_key = c.governorate_key || '/' || c.key)
         or jsonb_typeof(v) <> 'object' then
        v_bad := 'places.' || v_key;
      elsif (select count(*) from jsonb_object_keys(v)) <> 1 then
        v_bad := 'places.' || v_key;
      elsif v ? 'zone' then
        if not to_jsonb(c_zones) @> (v -> 'zone') then v_bad := 'places.' || v_key || '.zone'; end if;
      elsif v ? 'off' then
        if v -> 'off' <> 'true'::jsonb then v_bad := 'places.' || v_key || '.off'; end if;
      elsif v ? 'own' and jsonb_typeof(v -> 'own') = 'object' then
        select 'places.' || v_key || '.own.' || k into v_bad from jsonb_object_keys(v -> 'own') k where k <> all (c_row) order by k limit 1;
        v_bad := coalesce(v_bad, 'places.' || v_key || '.own.' || app.marketplace_delivery_row_error(v -> 'own', v_fast));
      else
        v_bad := 'places.' || v_key;
      end if;
      exit when v_bad is not null;
    end loop;
  end if;

  -- every product type has a size
  if v_bad is null then
    select 'types.' || coalesce(t.key, e.key) into v_bad
      from public.marketplace_product_types t
      full join jsonb_each(p -> 'types') e on e.key = t.key
     where t.key is null or e.key is null or jsonb_typeof(e.value) <> 'object'
        or not '["light", "medium", "heavy"]'::jsonb @> coalesce(e.value -> 'size', 'null'::jsonb)
        or not app.marketplace_whole_number(e.value -> 'raise_at', 0, 9999)
        or e.value - 'size' - 'raise_at' <> '{}'::jsonb
     order by 1 limit 1;
  end if;

  -- Aladdin's own offer: complete before it can be switched on
  if v_bad is null then
    v := p -> 'platform_offer';
    select 'platform_offer.' || k into v_bad from jsonb_object_keys(v) k where k <> all (array['on', 'min_egp', 'zones', 'last_day', 'max_showrooms']) order by k limit 1;
    if v_bad is null and jsonb_typeof(v -> 'on') is distinct from 'boolean' then v_bad := 'platform_offer.on'; end if;
    if v_bad is null and not (app.marketplace_whole_number(v -> 'min_egp', 1, 1000000)
                              or (v -> 'min_egp' = 'null'::jsonb and v -> 'on' = 'false'::jsonb)) is true then
      v_bad := 'platform_offer.min_egp';
    end if;
    if v_bad is null and (jsonb_typeof(v -> 'zones') is distinct from 'array' or not to_jsonb(c_zones) @> (v -> 'zones')
                          or (v -> 'on' = 'true'::jsonb and v -> 'zones' = '[]'::jsonb)) then
      v_bad := 'platform_offer.zones';
    end if;
    if v_bad is null and not app.marketplace_whole_number(v -> 'max_showrooms', 1, 20) then v_bad := 'platform_offer.max_showrooms'; end if;
    if v_bad is null then
      if jsonb_typeof(v -> 'last_day') = 'string' and v ->> 'last_day' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
        begin
          v_date := (v ->> 'last_day')::date;
        exception when others then
          v_bad := 'platform_offer.last_day';
        end;
      elsif (v -> 'last_day' = 'null'::jsonb and v -> 'on' = 'false'::jsonb) is not true then
        v_bad := 'platform_offer.last_day';
      end if;
    end if;
  end if;

  if v_bad is not null then
    raise exception 'invalid delivery prices: %', v_bad using errcode = '22023';
  end if;
end;
$$;

create or replace function app.marketplace_delivery_prices_current()
returns public.marketplace_delivery_price_versions language sql stable security definer set search_path = '' as $$
  select v from public.marketplace_delivery_price_versions v order by v.version desc limit 1;
$$;

-- ---------------------------------------------------------------------------
-- 4. Which prices, which size
-- ---------------------------------------------------------------------------
create or replace function app.marketplace_delivery_zone_key(p jsonb, p_gov text, p_area text)
returns text language sql immutable set search_path = '' as $$
  select coalesce(p #>> array['places', p_gov || '/' || p_area, 'zone'], p #>> array['governorates', p_gov]);
$$;
comment on function app.marketplace_delivery_zone_key(jsonb, text, text) is
  'The zone of a place, whether or not Aladdin delivers there: a showroom''s own prices are written per zone.';

create or replace function app.marketplace_delivery_zone(p jsonb, p_gov text, p_area text)
returns jsonb language sql immutable set search_path = '' as $$
  select case
    when x.place ? 'off' or x.zone is null then null
    when x.place ? 'own' then (x.place -> 'own') || jsonb_build_object('zone', x.zone, 'on', true, 'own', true)
    when (p #> array['zones', x.zone, 'on']) = 'true'::jsonb then (p #> array['zones', x.zone]) || jsonb_build_object('zone', x.zone, 'own', false)
  end
  from (select p #> array['places', p_gov || '/' || p_area] as place, app.marketplace_delivery_zone_key(p, p_gov, p_area) as zone) x;
$$;
comment on function app.marketplace_delivery_zone(jsonb, text, text) is
  'The prices of Aladdin''s courier for a place (each size: [normal, fast]); null when it does not deliver there.';

create or replace function app.marketplace_delivery_size(p jsonb, p_items jsonb)
returns text language sql immutable set search_path = '' as $$
  select (array['light', 'medium', 'heavy'])[coalesce(max(least(3, r.base + case when r.raise_at > 0 and r.qty >= r.raise_at then 1 else 0 end)), 2)]
    from (select case coalesce(p #>> array['types', i.type, 'size'], 'medium') when 'light' then 1 when 'medium' then 2 else 3 end as base,
                 coalesce((p #>> array['types', i.type, 'raise_at'])::integer, 0) as raise_at, i.qty
            from (select x ->> 'type' as type, sum((x ->> 'qty')::integer) as qty from jsonb_array_elements(p_items) x group by 1) i) r;
$$;
comment on function app.marketplace_delivery_size(jsonb, jsonb) is
  'The size one order is priced at: each type''s quantity may raise it one step, and the order takes the largest.';

-- ---------------------------------------------------------------------------
-- 5. The admin
-- ---------------------------------------------------------------------------
-- Every value by its path, so history can name what changed. One entry per place: a place is added or removed whole.
create or replace function app.marketplace_delivery_prices_leaves(p jsonb)
returns table (path text, value jsonb) language sql immutable set search_path = '' as $$
  with recursive t(path, value) as (
    select e.key, e.value from jsonb_each(p) e
    union all
    select t.path || '.' || c.key, c.value
      from t cross join lateral (
        select o.key, o.value from jsonb_each(case when jsonb_typeof(t.value) = 'object' then t.value else '{}'::jsonb end) o
        union all
        select (a.n - 1)::text, a.value
          from jsonb_array_elements(case when jsonb_typeof(t.value) = 'array' and t.path <> 'platform_offer.zones' then t.value else '[]'::jsonb end)
               with ordinality a(value, n)) c
     where t.path !~ '^places\.'
  )
  select t.path, t.value from t
   where t.path ~ '^places\.' or t.path = 'platform_offer.zones' or jsonb_typeof(t.value) not in ('object', 'array');
$$;

create or replace function public.admin_marketplace_delivery_prices()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_current public.marketplace_delivery_price_versions%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if not (app.has_admin_permission('marketplace_delivery.view') or app.has_admin_permission('marketplace_delivery.manage')) then
    raise exception 'permission marketplace_delivery.view is required' using errcode = '42501';
  end if;
  select * into v_current from app.marketplace_delivery_prices_current();
  return jsonb_build_object(
    'version', v_current.version,
    'settings', v_current.settings,
    'in_use', app.marketplace_central_payment_on(),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object(
               'version', x.version, 'at', x.created_at, 'reason', x.reason,
               'actor_name', (select coalesce(pr.display_name, pr.display_name_en, pr.display_name_ar)
                                from public.profiles pr where pr.user_id = x.created_by limit 1),
               'changes', coalesce((
                 select jsonb_agg(jsonb_build_object('key', coalesce(n.path, o.path), 'from', o.value, 'to', n.value) order by coalesce(n.path, o.path))
                   from app.marketplace_delivery_prices_leaves(x.settings) n
                   full join app.marketplace_delivery_prices_leaves(x.before) o on o.path = n.path
                  where x.before is not null and n.value is distinct from o.value), '[]'::jsonb))
             order by x.version desc)
        from (select v.*, (select b.settings from public.marketplace_delivery_price_versions b where b.version = v.version - 1) as before
                from public.marketplace_delivery_price_versions v order by v.version desc limit 30) x), '[]'::jsonb));
end;
$$;

create or replace function public.admin_marketplace_delivery_prices_save(p_settings jsonb, p_expected_version integer, p_reason text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_actor   uuid := (select auth.uid());
  v_reason  text;
  v_current public.marketplace_delivery_price_versions%rowtype;
begin
  if v_actor is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if not app.has_admin_permission('marketplace_delivery.manage') then
    raise exception 'permission marketplace_delivery.manage is required' using errcode = '42501';
  end if;
  v_reason := app.site_content_reason(p_reason);
  -- one save at a time: the second waits here, then finds a newer version than the one it was based on
  perform pg_advisory_xact_lock(hashtext('marketplace_delivery_prices'));
  select * into v_current from public.marketplace_delivery_price_versions v order by v.version desc limit 1;
  if p_expected_version is distinct from v_current.version then
    raise exception 'stale settings' using errcode = '22023';
  end if;
  perform app.marketplace_delivery_prices_check(p_settings);
  if p_settings = v_current.settings then
    raise exception 'no changes' using errcode = '22023';
  end if;
  insert into public.marketplace_delivery_price_versions (version, settings, reason, created_by)
  values (v_current.version + 1, p_settings, v_reason, v_actor);
  return v_current.version + 1;
end;
$$;

revoke all on function app.marketplace_central_payment_on(), app.marketplace_whole_number(jsonb, integer, integer),
  app.marketplace_delivery_row_error(jsonb, boolean), app.marketplace_delivery_prices_check(jsonb), app.marketplace_delivery_prices_current(),
  app.marketplace_delivery_zone_key(jsonb, text, text), app.marketplace_delivery_zone(jsonb, text, text),
  app.marketplace_delivery_size(jsonb, jsonb), app.marketplace_delivery_prices_leaves(jsonb),
  public.admin_marketplace_delivery_prices(), public.admin_marketplace_delivery_prices_save(jsonb, integer, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_marketplace_delivery_prices(),
  public.admin_marketplace_delivery_prices_save(jsonb, integer, text) to authenticated;

-- Example prices, not decided rates: the owner enters the real ones on the page before launch.
do $seed$
declare
  v_start constant jsonb := '{
    "zones": {
      "z1": {"on": true, "days": [1, 2], "light": [60, 110], "medium": [200, 300], "heavy": [600, 900]},
      "z2": {"on": true, "days": [2, 4], "light": [90, 160], "medium": [450, 700], "heavy": [1200, 1800]},
      "z3": {"on": true, "days": [3, 6], "light": [120, 220], "medium": [900, 1400], "heavy": [2200, 3200]}},
    "governorates": {
      "cairo": "z1", "giza": "z1",
      "alexandria": "z2", "beheira": "z2", "dakahlia": "z2", "damietta": "z2", "gharbia": "z2", "ismailia": "z2",
      "kafr-el-sheikh": "z2", "monufia": "z2", "port-said": "z2", "qalyubia": "z2", "sharqia": "z2", "suez": "z2",
      "assiut": "z3", "aswan": "z3", "beni-suef": "z3", "fayoum": "z3", "luxor": "z3", "matrouh": "z3", "minya": "z3",
      "new-valley": "z3", "north-sinai": "z3", "qena": "z3", "red-sea": "z3", "sohag": "z3", "south-sinai": "z3"},
    "places": {"qalyubia/obour": {"zone": "z1"}},
    "types": {
      "wallpaper": {"size": "light", "raise_at": 50}, "poster": {"size": "light", "raise_at": 0},
      "corner_trim": {"size": "light", "raise_at": 60}, "curtain": {"size": "light", "raise_at": 20},
      "cornice": {"size": "medium", "raise_at": 60}, "skirting": {"size": "medium", "raise_at": 60},
      "wall_panel": {"size": "medium", "raise_at": 40}, "wood_alternative": {"size": "medium", "raise_at": 40},
      "marble_alternative": {"size": "medium", "raise_at": 20}, "sheeboard": {"size": "medium", "raise_at": 20},
      "interior_door": {"size": "medium", "raise_at": 6}, "armored_door": {"size": "heavy", "raise_at": 0},
      "vinyl_flooring": {"size": "medium", "raise_at": 20}, "spc_flooring": {"size": "medium", "raise_at": 20},
      "hdf_flooring": {"size": "medium", "raise_at": 20}, "paint": {"size": "medium", "raise_at": 15}},
    "fast_enabled": true, "fast_by": "aladdin", "seller_offers": true,
    "platform_offer": {"on": false, "min_egp": null, "zones": [], "last_day": null, "max_showrooms": 3},
    "allow_percent": 20, "approve_percent": 50
  }';
begin
  perform app.marketplace_delivery_prices_check(v_start);
  insert into public.marketplace_delivery_price_versions (version, settings, reason) values (1, v_start, 'Start values');
end;
$seed$;
