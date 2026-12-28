-- Delivery in the catalogue, the cart and checkout, priced from Aladdin's list or the showroom's zone prices (ADR-0046, stage 2).
--
-- WHAT
--   1. app.marketplace_delivery_calc: one answer for one showroom's part of a cart - the terms the buyer screens already read,
--      whether delivery is free, whose offer made it free, and who bears it.
--      app.marketplace_delivery_cart: the same for a whole cart. A showroom's own offer covers its own part first; Aladdin's offer
--      counts what is left together.
--   2. marketplace_orders.delivery_basis: what an order's delivery was priced from. Internal: no screen returns it.
--   3. The existing functions ask it while the central payment switch is ON.
--
-- WHILE THE SWITCH IS OFF every answer is the one of today: each change below is an early branch or a condition on the switch.
-- Existing functions are patched as text; a patch that does not find its text exactly once stops the migration.

alter table public.marketplace_orders add column delivery_basis jsonb;
comment on column public.marketplace_orders.delivery_basis is
  'What delivery was priced from: price list version, mode, zone, size, speed, normal price, who bears it and whose offer. Null for pickup and for orders placed while the central payment switch was off.';

create or replace function app.marketplace_delivery_calc(p_seller uuid, p_gov text, p_area text, p_items jsonb, p_subtotal numeric, p_all_free boolean)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_gov      text := case when p_gov ~ '^[a-z0-9][a-z0-9-]{0,63}$' then p_gov end;
  v_area     text := case when p_area ~ '^[a-z0-9][a-z0-9-]{0,63}$' then p_area end;
  v_today    date := (now() at time zone 'Africa/Cairo')::date;
  v_version  integer;
  p          jsonb;
  v_mode     text := app.marketplace_delivery_mode(p_seller);
  v_size     text;
  v_zone     text;
  z          jsonb;
  s          public.marketplace_seller_delivery_settings;
  r          public.marketplace_delivery_rates;
  v_pickup   boolean := exists (select 1 from public.marketplace_stock_locations l
                                where l.organization_id = p_seller and l.is_active and l.supports_pickup);
  v_status   text;
  v_fee      numeric;
  v_fast     numeric;
  v_fee_min  numeric;
  v_fee_max  numeric;
  v_dmin     integer;
  v_dmax     integer;
  v_offer    jsonb;
  v_min_s    numeric; -- the showroom's offer starts here
  v_min_a    numeric; -- Aladdin's offer starts here
  v_free_s   boolean := false;
  v_free_a   boolean := false;
  v_by       text;
begin
  select c.version, c.settings into v_version, p from app.marketplace_delivery_prices_current() c;
  select * into s from public.marketplace_seller_delivery_settings x where x.seller_organization_id = p_seller;
  v_size := case when p_items is not null then app.marketplace_delivery_size(p, p_items) end;

  if v_gov is not null then
    v_zone := app.marketplace_delivery_zone_key(p, v_gov, v_area);
    select * into r from public.marketplace_delivery_rates x
     where x.seller_organization_id = p_seller and x.governorate_key = v_gov and (x.area_key = v_area or x.area_key is null)
     order by (x.area_key is null) limit 1;
    if v_mode = 'aladdin' then
      z := app.marketplace_delivery_zone(p, v_gov, v_area);
      v_fee := (z -> coalesce(v_size, 'medium') ->> 0)::numeric;
      v_fast := case when (p ->> 'fast_enabled')::boolean then (z -> coalesce(v_size, 'medium') ->> 1)::numeric end;
      v_dmin := (z -> 'days' ->> 0)::integer;
      v_dmax := (z -> 'days' ->> 1)::integer;
    elsif r.id is not null and r.duration_min_days is not null
          and not exists (select 1 from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) i
                            join public.marketplace_product_types t on t.key = i ->> 'type'
                           where not app.marketplace_type_delivers(p_seller, t.id, v_gov, v_area)) then
      -- a price that waits for an admin is never read here
      select max(x.live_egp) filter (where x.speed = 'normal'), max(x.live_egp) filter (where x.speed = 'fast')
        into v_fee, v_fast
        from public.marketplace_seller_zone_prices x
       where x.seller_organization_id = p_seller and x.zone = v_zone and x.size = coalesce(v_size, 'medium');
      if not (p ->> 'fast_enabled')::boolean or p ->> 'fast_by' <> 'all' then v_fast := null; end if;
      v_dmin := r.duration_min_days;
      v_dmax := r.duration_max_days;
    end if;
    v_status := case when v_fee is not null then 'available' else 'not_available' end;
    if v_fee is null then
      v_dmin := null; v_dmax := null; v_fast := null;
    end if;
  elsif v_mode = 'aladdin' then
    select min((x.row -> y.size ->> 0)::numeric), max((x.row -> y.size ->> 0)::numeric), min((x.row -> 'days' ->> 0)::integer), max((x.row -> 'days' ->> 1)::integer)
      into v_fee_min, v_fee_max, v_dmin, v_dmax
      from (select e.value as row from jsonb_each(p -> 'zones') e where (e.value ->> 'on')::boolean
            union all
            select e.value -> 'own' from jsonb_each(p -> 'places') e where e.value ? 'own') x
     cross join (select unnest(array['light', 'medium', 'heavy']) as size) y
     where v_size is null or y.size = v_size;
    v_status := case when v_fee_min is not null then 'needs_area' when v_pickup then 'pickup_only' else 'none' end;
  else
    select min(x.live_egp), max(x.live_egp) into v_fee_min, v_fee_max
      from public.marketplace_seller_zone_prices x
     where x.seller_organization_id = p_seller and x.speed = 'normal' and x.live_egp is not null and (v_size is null or x.size = v_size)
       and x.zone = any (app.marketplace_delivery_reached_zones(p_seller));
    select min(x.duration_min_days), max(x.duration_max_days) into v_dmin, v_dmax
      from public.marketplace_delivery_rates x where x.seller_organization_id = p_seller and x.duration_min_days is not null;
    v_status := case when v_fee_min is not null and v_dmin is not null then 'needs_area' when v_pickup then 'pickup_only' else 'none' end;
  end if;

  -- whoever makes an offer pays for it; the showroom's own offer comes first
  if v_mode = 'self' or (p ->> 'seller_offers')::boolean then
    v_min_s := coalesce(r.free_shipping_min_egp, s.free_shipping_min_egp);
  end if;
  v_offer := p -> 'platform_offer';
  if v_mode = 'aladdin' and v_fee is not null and (v_offer ->> 'on')::boolean and v_offer -> 'zones' ? v_zone and v_today <= (v_offer ->> 'last_day')::date then
    v_min_a := (v_offer ->> 'min_egp')::numeric;
  end if;
  if v_fee > 0 then
    v_free_s := coalesce(p_all_free, false) or coalesce(p_subtotal >= v_min_s, false);
    v_free_a := coalesce(p_subtotal >= v_min_a, false);
    v_by := case when v_free_s then 'seller' when v_free_a then 'aladdin' end;
  end if;

  return jsonb_build_object(
    'terms', jsonb_build_object(
      'configured', s.preparation_days is not null,
      'status', v_status,
      'fee_egp', v_fee, 'fee_min_egp', v_fee_min, 'fee_max_egp', v_fee_max,
      'prep_days', s.preparation_days,
      'min_days', s.preparation_days + v_dmin, 'max_days', s.preparation_days + v_dmax,
      'earliest', to_char(v_today + (s.preparation_days + v_dmin), 'YYYY-MM-DD'),
      'latest', to_char(v_today + (s.preparation_days + v_dmax), 'YYYY-MM-DD'),
      'free_min_egp', least(v_min_s, v_min_a),
      -- the buyer screens add this to the normal price
      'next_day', case when v_fast is not null and s.preparation_days is not null
                       then jsonb_build_object('fee_egp', greatest(v_fast - v_fee, 0), 'arrival', to_char(v_today + s.preparation_days + 1, 'YYYY-MM-DD')) end,
      'pickup_available', v_pickup, 'pickup_instructions', s.pickup_instructions,
      'delivered_by', case v_mode when 'self' then 'showroom' else 'aladdin' end),
    'free_offer', case v_by when 'seller' then 'showroom' else v_by end,
    'platform_min_egp', v_min_a,
    'basis', case when v_fee is not null then jsonb_build_object('version', v_version, 'mode', v_mode, 'zone', v_zone, 'size', coalesce(v_size, 'medium'),
      'normal_egp', v_fee, 'borne_by', coalesce(v_by, 'buyer'), 'offer', v_by) end);
end;
$$;
comment on function app.marketplace_delivery_calc(uuid, text, text, jsonb, numeric, boolean) is
  'Delivery of one showroom''s part of a cart. items: [{"type", "qty"}], null when unknown. "basis" and "platform_min_egp" are internal and never sent to a browser.';

create or replace function app.marketplace_delivery_cart(p_gov text, p_area text, p_parts jsonb)
returns table (seller uuid, calc jsonb) language sql stable security definer set search_path = '' as $$
  with part as (
    select (x ->> 'seller')::uuid as seller, (x ->> 'subtotal')::numeric as subtotal,
           app.marketplace_delivery_calc((x ->> 'seller')::uuid, p_gov, p_area, x -> 'items', (x ->> 'subtotal')::numeric, (x ->> 'all_free')::boolean) as calc
      from jsonb_array_elements(p_parts) x
  ), rest as ( -- what Aladdin's offer may cover: its courier, its zones, a fee, and no offer of the showroom's own
    select t.seller, sum(t.subtotal) over () >= (t.calc ->> 'platform_min_egp')::numeric
             and row_number() over (order by (t.calc -> 'terms' ->> 'fee_egp')::numeric desc, t.subtotal desc, t.seller)
                 <= (select (c.settings #>> '{platform_offer,max_showrooms}')::integer from app.marketplace_delivery_prices_current() c) as free
      from part t
     where t.calc ->> 'platform_min_egp' is not null and (t.calc -> 'terms' ->> 'fee_egp')::numeric > 0 and t.calc ->> 'free_offer' is distinct from 'showroom'
  )
  select t.seller, case when r.seller is null then t.calc
           else t.calc || jsonb_build_object('free_offer', case when r.free then 'aladdin' end,
                  'basis', (t.calc -> 'basis') || jsonb_build_object('borne_by', case when r.free then 'aladdin' else 'buyer' end, 'offer', case when r.free then 'aladdin' end)) end
    from part t left join rest r on r.seller = t.seller;
$$;
comment on function app.marketplace_delivery_cart(text, text, jsonb) is
  'Delivery of a cart, one row per showroom. parts: [{"seller", "items", "subtotal", "all_free"}]. Past the limit of showrooms, the dearest deliveries are the free ones.';

create or replace function app.marketplace_delivery_terms_v2(p_seller uuid, p_gov text, p_area text, p_items jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.marketplace_delivery_calc(p_seller, p_gov, p_area, p_items, null, null) -> 'terms';
$$;

-- Can this showroom deliver at all while the switch is on?
create or replace function app.marketplace_delivery_possible(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.marketplace_delivery_mode(p_org) = 'aladdin' or exists (
    select 1 from public.marketplace_delivery_rates r
      join public.marketplace_seller_zone_prices x on x.seller_organization_id = r.seller_organization_id and x.speed = 'normal' and x.live_egp is not null
     where r.seller_organization_id = p_org and r.duration_min_days is not null
       and x.zone = app.marketplace_delivery_zone_key((select settings from app.marketplace_delivery_prices_current()), r.governorate_key, r.area_key));
$$;

revoke all on function app.marketplace_delivery_calc(uuid, text, text, jsonb, numeric, boolean), app.marketplace_delivery_cart(text, text, jsonb), app.marketplace_delivery_terms_v2(uuid, text, text, jsonb),
  app.marketplace_delivery_possible(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- The existing functions
-- ---------------------------------------------------------------------------
create or replace function pg_temp.patch_function_once(p_fn regprocedure, p_old text, p_new text)
returns void language plpgsql as $f$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
begin
  if (length(v_def) - length(replace(v_def, p_old, ''))) <> length(p_old) then
    raise exception 'delivery patch of %: expected exactly one match of "%"', p_fn, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$f$;

-- callers that know no product
select pg_temp.patch_function_once('app.marketplace_delivery_terms(uuid, text, text)', E'\nbegin\n',
  E'\nbegin\n  if app.marketplace_central_payment_on() then\n    return app.marketplace_delivery_terms_v2(p_seller, p_governorate, p_area, null);\n  end if;\n');

-- a product page and a catalogue card show the price of one piece
select pg_temp.patch_function_once('app.marketplace_delivery_terms_for_type(uuid, uuid, text, text)', E'  select case\n',
  E'  select case\n    when app.marketplace_central_payment_on() then app.marketplace_delivery_terms_v2(p_seller, p_gov, p_area,\n'
  || E'      (select jsonb_build_array(jsonb_build_object(''type'', y.key, ''qty'', 1)) from public.marketplace_product_types y where y.id = p_type))\n');
select pg_temp.patch_function_once(
  'public.marketplace_public_browse(text, text, text, text, integer, integer, numeric, numeric, jsonb, boolean, integer, text, text, text, text[])',
  '(select app.marketplace_delivery_terms(p.seller_organization_id, pr.gov, pr.area) as terms) d',
  '(select case when app.marketplace_central_payment_on() then app.marketplace_delivery_terms_for_type(p.seller_organization_id, p.product_type_id, pr.gov, pr.area)'
  || ' else app.marketplace_delivery_terms(p.seller_organization_id, pr.gov, pr.area) end as terms) d');

-- a product the showroom marked free: only while showrooms may offer it
select pg_temp.patch_function_once('app.marketplace_product_ships_free(uuid)',
  'where f.product_id = p_product_id);',
  E'where f.product_id = p_product_id\n    and (not app.marketplace_central_payment_on() or app.marketplace_delivery_mode(f.seller_organization_id) = ''self''\n'
  || E'         or (select (c.settings ->> ''seller_offers'')::boolean from app.marketplace_delivery_prices_current() c)));');

select pg_temp.patch_function_once('public.marketplace_public_delivery(text, text, text, text)', E'    ''product_free'', v_flag,\n    ''pickup_address'', v_address);',
  E'    ''product_free'', v_flag,\n    ''pickup_address'', v_address)\n'
  || E'    || case when app.marketplace_central_payment_on() then jsonb_build_object(''free_offer'', app.marketplace_delivery_calc(v_p.seller_organization_id, v_gov, v_area,\n'
  || E'         (select jsonb_build_array(jsonb_build_object(''type'', y.key, ''qty'', 1)) from public.marketplace_product_types y where y.id = v_p.product_type_id),\n'
  || E'         v_price, v_flag) -> ''free_offer'') else ''{}''::jsonb end;');

-- the cart: quantities (optional, 1 when absent) decide the size
select pg_temp.patch_function_once('public.marketplace_public_cart(jsonb, text, text)',
  'select t.ord::int as ord, req.slug, req.sku, p.id as product_id,',
  E'select t.ord::int as ord, req.slug, req.sku,\n           case when coalesce(t.x ->> ''qty'', '''') ~ ''^[0-9]{1,4}$'' then greatest((t.x ->> ''qty'')::int, 1) else 1 end as qty, p.id as product_id,');
select pg_temp.patch_function_once('public.marketplace_public_cart(jsonb, text, text)',
  E'where r.variant_id is not null group by r.seller_id\n  )',
  E'where r.variant_id is not null group by r.seller_id\n  ), priced as (\n'
  || E'    select d.seller, d.calc from app.marketplace_delivery_cart(v_gov, v_area, case when v_gov is not null and app.marketplace_central_payment_on() then (\n'
  || E'      select jsonb_agg(g.part) from (\n'
  || E'        select jsonb_build_object(''seller'', rr.seller_id, ''items'', jsonb_agg(jsonb_build_object(''type'', cty.key, ''qty'', rr.qty)),\n'
  || E'                 ''subtotal'', sum(round(cv.price_egp * rr.qty, 2)), ''all_free'', bool_and(app.marketplace_product_ships_free(cp.id))) as part\n'
  || E'          from resolved rr\n'
  || E'          join public.marketplace_products cp on cp.id = rr.product_id\n'
  || E'          join public.marketplace_product_types cty on cty.id = cp.product_type_id\n'
  || E'          join public.marketplace_product_variants cv on cv.id = rr.variant_id\n'
  || E'         group by rr.seller_id) g) end) d\n  )');
select pg_temp.patch_function_once('public.marketplace_public_cart(jsonb, text, text)',
  'when v_gov is null then jsonb_build_object(''status'', ''needs_area'')',
  E'when v_gov is null then jsonb_build_object(''status'', ''needs_area'')\n'
  || E'                 when app.marketplace_central_payment_on() then (\n'
  || E'                   select case when c.calc -> ''terms'' ->> ''status'' <> ''available'' then jsonb_build_object(''status'', ''not_available'')\n'
  || E'                     else jsonb_build_object(''status'', ''available'', ''fee_egp'', c.calc -> ''terms'' -> ''fee_egp'', ''free_min_egp'', c.calc -> ''terms'' -> ''free_min_egp'',\n'
  || E'                       ''delivered_by'', c.calc -> ''terms'' -> ''delivered_by'', ''free_offer'', c.calc -> ''free_offer'') end\n'
  || E'                   from priced c where c.seller = s.seller_id)');

-- checkout
select pg_temp.patch_function_once('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)', E'  v_terms    jsonb;\n', E'  v_terms    jsonb;\n  v_calc     jsonb;\n');
select pg_temp.patch_function_once('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  '      v_terms := app.marketplace_delivery_terms(v_seller, a.governorate_key, a.area_key);',
  E'      if app.marketplace_central_payment_on() then\n'
  || E'        v_calc := app.marketplace_delivery_calc(v_seller, a.governorate_key, a.area_key,\n'
  || E'          (select jsonb_agg(jsonb_build_object(''type'', qt.key, ''qty'', (qx ->> ''qty'')::int)) from jsonb_array_elements(v_rows) qx\n'
  || E'             join public.marketplace_products qp on qp.id = (qx ->> ''product_id'')::uuid join public.marketplace_product_types qt on qt.id = qp.product_type_id),\n'
  || E'          v_subtotal, v_flagged = v_count);\n'
  || E'        v_terms := v_calc -> ''terms'';\n'
  || E'      else\n'
  || E'        v_terms := app.marketplace_delivery_terms(v_seller, a.governorate_key, a.area_key);\n'
  || E'      end if;');
select pg_temp.patch_function_once('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  'or exists (select 1 from jsonb_array_elements(v_rows) bx join', 'or v_calc is null and exists (select 1 from jsonb_array_elements(v_rows) bx join');
select pg_temp.patch_function_once('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  '''next_day'', case when v_nd is not null and v_nd <> ''null''::jsonb then v_nd end),',
  E'''next_day'', case when v_nd is not null and v_nd <> ''null''::jsonb then v_nd end)\n'
  || E'      || case when v_calc is null then ''{}''::jsonb else jsonb_build_object(''delivered_by'', v_terms -> ''delivered_by'', ''free_offer'', v_calc -> ''free_offer'') end,');
select pg_temp.patch_function_once('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  '''recipient_name'', v_recip_name, ''recipient_phone'', v_recip_phone, ''lines'', v_internal));',
  E'''recipient_name'', v_recip_name, ''recipient_phone'', v_recip_phone, ''lines'', v_internal)\n'
  || E'      || case when v_calc -> ''basis'' <> ''null''::jsonb then jsonb_build_object(''delivery_basis'', (v_calc -> ''basis'') || jsonb_build_object(''speed'', p_delivery_speed)) else ''{}''::jsonb end);');
select pg_temp.patch_function_once('public.marketplace_checkout_confirm(uuid, text, text, text)',
  'paid_now_egp, balance_due_egp, stock_state, source)', 'paid_now_egp, balance_due_egp, stock_state, source, delivery_basis)');
select pg_temp.patch_function_once('public.marketplace_checkout_confirm(uuid, text, text, text)',
  '(q ->> ''total_egp'')::numeric - v_pay_now, ''pending'', ''v2'')', '(q ->> ''total_egp'')::numeric - v_pay_now, ''pending'', ''v2'', q -> ''_internal'' -> ''delivery_basis'')');

-- the first checkout (no screen calls it any more) reads the old prices, so it cannot be used with the new ones
select pg_temp.patch_function_once('public.marketplace_checkout_place(jsonb, jsonb, jsonb, text)', E'\nbegin\n',
  E'\nbegin\n  if app.marketplace_central_payment_on() then\n    raise exception ''mp:quote_changed'' using errcode = ''23514'';\n  end if;\n');

-- what a showroom still has to fill in: with Aladdin's courier only the preparation days
select pg_temp.patch_function_once('app.marketplace_seller_commerce_missing(uuid)',
  'case when not exists (select 1 from public.marketplace_delivery_rates r where r.seller_organization_id = p_org)',
  'case when case when app.marketplace_central_payment_on() then not app.marketplace_delivery_possible(p_org)'
  || E'\n                   else not exists (select 1 from public.marketplace_delivery_rates r where r.seller_organization_id = p_org) end');
select pg_temp.patch_function_once('app.marketplace_seller_commerce_missing(uuid)',
  E'case when exists (select 1 from public.marketplace_delivery_rates r\n                      where r.seller_organization_id = p_org and r.fee_egp is null)',
  E'case when not app.marketplace_central_payment_on() and exists (select 1 from public.marketplace_delivery_rates r\n                      where r.seller_organization_id = p_org and r.fee_egp is null)');
select pg_temp.patch_function_once('app.marketplace_seller_commerce_missing(uuid)',
  E'case when exists (select 1 from public.marketplace_delivery_rates r\n                      where r.seller_organization_id = p_org and r.duration_min_days is null)',
  E'case when not app.marketplace_central_payment_on() and exists (select 1 from public.marketplace_delivery_rates r\n                      where r.seller_organization_id = p_org and r.duration_min_days is null)');
