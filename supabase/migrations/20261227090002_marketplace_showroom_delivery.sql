-- migration-policy: destructive-reviewed - only re-creates two CHECK constraints with more allowed values; no data is touched.
-- Who delivers a showroom's orders, and the showroom's own delivery prices (ADR-0046, stage 2).
--
-- WHAT
--   1. marketplace_seller_delivery_modes: Aladdin's courier (the default) or the showroom itself, and the request to do so.
--      The payment setting self_delivery decides who may: none, approved showrooms, or all (except a refused one).
--   2. marketplace_seller_zone_prices: one price per zone, size and speed. A price far above Aladdin's waits for an admin;
--      the price that worked before keeps working meanwhile.
--   3. The showroom's and the admin's functions, four notification templates and five audit kinds.
--
-- NOTHING IS PRICED FROM HERE YET: the next migration does that, and only while the central payment switch is on.
-- The tables are closed to every client role; the functions check who asks.

create or replace function pg_temp.extend_in_check(p_table regclass, p_constraint text, p_column text, p_new text[])
returns void language plpgsql as $f$
declare
  v_def  text;
  v_vals text[];
begin
  select pg_get_constraintdef(c.oid) into v_def from pg_constraint c where c.conrelid = p_table and c.conname = p_constraint;
  if v_def is null then raise exception 'constraint % not found', p_constraint; end if;
  select coalesce(array_agg(distinct m[1]), '{}') into v_vals from regexp_matches(v_def, '''([^'']+)''::text', 'g') as m;
  v_vals := (select array_agg(distinct x order by x) from unnest(v_vals || p_new) x);
  execute format('alter table %s drop constraint %I', p_table, p_constraint);
  execute format('alter table %s add constraint %I check (%I in (%s))', p_table, p_constraint, p_column,
                 (select string_agg(quote_literal(x), ', ' order by x) from unnest(v_vals) x));
end;
$f$;
select pg_temp.extend_in_check('public.marketplace_seller_settings_events'::regclass, 'ck_mp_settings_events_kind', 'kind',
  array['self_delivery_request', 'self_delivery_review', 'delivery_mode', 'zone_prices', 'zone_price_review']);
select pg_temp.extend_in_check('public.notifications'::regclass, 'ck_notifications_event_type_known', 'event_type',
  array['marketplace.delivery.self_approved', 'marketplace.delivery.self_refused', 'marketplace.delivery.price_approved', 'marketplace.delivery.price_change_asked']);

insert into public.notification_templates
  (key, event_type, variables, default_title_ar, default_body_ar, default_title_en, default_body_en) values
  ('marketplace.delivery.self_approved', 'marketplace.delivery.self_approved', array['showroom_name', 'message'],
   'يمكنك التوصيل بنفسك', 'وافق علاء الدين على أن يوصّل {showroom_name} طلباته بنفسه. اكتب أسعارك ثم اختر «أنا أوصّل».',
   'You can deliver yourself', 'Aladdin approved {showroom_name} to deliver its own orders. Write your prices, then choose "I deliver".'),
  ('marketplace.delivery.self_refused', 'marketplace.delivery.self_refused', array['showroom_name', 'message'],
   'مندوب علاء الدين يوصّل طلباتك', 'طلبات {showroom_name} الجديدة يوصّلها مندوب علاء الدين. أسعارك محفوظة. السبب: {message}',
   'Aladdin''s courier delivers your orders', 'New orders of {showroom_name} are delivered by Aladdin''s courier. Your prices are kept. Reason: {message}'),
  ('marketplace.delivery.price_approved', 'marketplace.delivery.price_approved', array['showroom_name', 'price_name', 'price'],
   'تمت الموافقة على سعر التوصيل', 'سعر {price_name} أصبح {price} ج.م ويظهر للزبائن الآن.',
   'Your delivery price was approved', 'The price for {price_name} is now EGP {price} and buyers see it.'),
  ('marketplace.delivery.price_change_asked', 'marketplace.delivery.price_change_asked', array['showroom_name', 'price_name', 'price', 'message'],
   'علاء الدين يطلب تعديل سعر توصيل', 'سعر {price_name} ({price} ج.م) يحتاج إلى تعديل. {message}',
   'Aladdin asks you to change a delivery price', 'The price for {price_name} (EGP {price}) needs a change. {message}')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
create table public.marketplace_seller_delivery_modes (
  seller_organization_id uuid        primary key references public.organizations (id) on delete restrict,
  mode                   text        not null default 'aladdin',
  request                text        not null default 'none',
  requested_at           timestamptz,
  reviewed_by            uuid,
  reviewed_at            timestamptz,
  review_note            text,
  updated_at             timestamptz not null default now(),
  constraint ck_mp_delivery_mode check (mode in ('aladdin', 'self')),
  constraint ck_mp_delivery_mode_request check (request in ('none', 'asked', 'approved', 'refused')),
  constraint ck_mp_delivery_mode_note check (review_note is null or char_length(review_note) <= 500)
);
comment on table public.marketplace_seller_delivery_modes is
  'What the showroom chose. What applies is app.marketplace_delivery_mode(): self only while the showroom is also allowed to.';

create table public.marketplace_seller_zone_prices (
  seller_organization_id uuid        not null references public.organizations (id) on delete restrict,
  zone                   text        not null,
  size                   text        not null,
  speed                  text        not null,
  live_egp               numeric(10,2),
  pending_egp            numeric(10,2),
  approved_egp           numeric(10,2),
  change_requested       boolean     not null default false,
  request_note           text,
  revision               integer     not null default 1,
  updated_at             timestamptz not null default now(),
  primary key (seller_organization_id, zone, size, speed),
  constraint ck_mp_zone_price_key check (zone in ('z1', 'z2', 'z3') and size in ('light', 'medium', 'heavy') and speed in ('normal', 'fast')),
  constraint ck_mp_zone_price_amounts check (coalesce(live_egp, 0) between 0 and 20000 and coalesce(pending_egp, 0) between 0 and 20000
    and coalesce(approved_egp, 0) between 0 and 20000 and (live_egp is not null or pending_egp is not null)),
  constraint ck_mp_zone_price_note check (request_note is null or char_length(request_note) <= 500)
);
comment on table public.marketplace_seller_zone_prices is
  'live_egp is what buyers pay. pending_egp waits for an admin and is never charged. approved_egp is the highest price an admin accepted.';

create trigger marketplace_seller_delivery_modes_updated_at before update on public.marketplace_seller_delivery_modes
  for each row execute function app.set_updated_at();
create trigger marketplace_seller_zone_prices_updated_at before update on public.marketplace_seller_zone_prices
  for each row execute function app.set_updated_at();
alter table public.marketplace_seller_delivery_modes enable row level security;
alter table public.marketplace_seller_zone_prices enable row level security;
revoke all on public.marketplace_seller_delivery_modes, public.marketplace_seller_zone_prices from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Rules
-- ---------------------------------------------------------------------------
create or replace function app.marketplace_self_delivery_allowed(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case (select c.settings ->> 'self_delivery' from app.marketplace_payment_settings_current() c)
           -- a request after a refusal still waits for an admin
           when 'all' then coalesce(m.request in ('none', 'approved') or (m.request = 'asked' and m.reviewed_at is null), true)
           when 'approved' then coalesce(m.request, 'none') = 'approved'
           else false end
    from (select p_org as id) o left join public.marketplace_seller_delivery_modes m on m.seller_organization_id = o.id;
$$;

create or replace function app.marketplace_delivery_mode(p_org uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.marketplace_seller_delivery_modes m where m.seller_organization_id = p_org and m.mode = 'self')
               and app.marketplace_self_delivery_allowed(p_org) then 'self' else 'aladdin' end;
$$;

-- exact numbers, never a rounded percentage: 20% above is fine, a pound more is not
create or replace function app.marketplace_price_grade(p_price numeric, p_reference numeric, p_allow integer, p_approve integer)
returns text language sql immutable set search_path = '' as $$
  select case when p_price * 100 > p_reference * (100 + p_approve) then 'held'
              when p_price * 100 > p_reference * (100 + p_allow) then 'high'
              else 'fine' end;
$$;

-- The zones the showroom's places are in. A whole governorate also reaches the zones its exceptions follow.
create or replace function app.marketplace_delivery_reached_zones(p_org uuid)
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct z.zone order by z.zone), '{}')
    from (select settings as p from app.marketplace_delivery_prices_current()) s
    join public.marketplace_delivery_rates r on r.seller_organization_id = p_org
   cross join lateral (
     select app.marketplace_delivery_zone_key(s.p, r.governorate_key, r.area_key) as zone
     union all
     select e.value ->> 'zone' from jsonb_each(s.p -> 'places') e
      where r.area_key is null and split_part(e.key, '/', 1) = r.governorate_key) z
   where z.zone is not null;
$$;

create or replace function app.marketplace_delivery_price_name(p_zone text, p_size text, p_speed text, p_ar boolean)
returns text language sql immutable set search_path = '' as $$
  select case when p_ar
    then case p_zone when 'z1' then 'القاهرة والجيزة' when 'z2' then 'الدلتا والقناة والإسكندرية' else 'الصعيد والمحافظات البعيدة' end || '، '
         || case p_size when 'light' then 'خفيف' when 'medium' then 'متوسط' else 'ثقيل' end || case p_speed when 'fast' then '، سريع' else '' end
    else case p_zone when 'z1' then 'Cairo and Giza' when 'z2' then 'Delta, Canal and Alexandria' else 'Upper Egypt and far governorates' end || ', '
         || p_size || case p_speed when 'fast' then ', fast' else '' end end;
$$;

create or replace function app.marketplace_delivery_notify(p_org uuid, p_key text, p_vars jsonb, p_ar jsonb, p_en jsonb)
returns void language sql security definer set search_path = '' as $$
  select app.notify_from_template(o.user_id, p_org, p_key, 'marketplace_seller', p_org, '/showroom/marketplace/delivery',
           p_vars || jsonb_build_object('showroom_name', (select g.name from public.organizations g where g.id = p_org)), p_ar, p_en)
    from (select distinct m.user_id from public.memberships m
            join public.membership_capabilities c on c.membership_id = m.id and c.capability_key = 'org.manage'
           where m.organization_id = p_org and m.status = 'active') o;
$$;

-- ---------------------------------------------------------------------------
-- 3. The showroom
-- ---------------------------------------------------------------------------
create or replace function public.marketplace_seller_delivery_plan_get(p_organization_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_doc   jsonb;
  m       public.marketplace_seller_delivery_modes;
  v_self  text;
  v_reach text[];
begin
  perform app.marketplace_assert_seller_reader(p_organization_id);
  select settings into v_doc from app.marketplace_delivery_prices_current();
  select settings ->> 'self_delivery' into v_self from app.marketplace_payment_settings_current();
  select * into m from public.marketplace_seller_delivery_modes x where x.seller_organization_id = p_organization_id;
  v_reach := app.marketplace_delivery_reached_zones(p_organization_id);
  return jsonb_build_object(
    'on', app.marketplace_central_payment_on(),
    'mode', coalesce(m.mode, 'aladdin'),
    'effective', app.marketplace_delivery_mode(p_organization_id),
    'self_delivery', v_self,
    'allowed', app.marketplace_self_delivery_allowed(p_organization_id),
    'request', coalesce(m.request, 'none'),
    'review_note', m.review_note,
    'fast', (v_doc ->> 'fast_enabled')::boolean and v_doc ->> 'fast_by' = 'all',
    'seller_offers', (v_doc ->> 'seller_offers')::boolean,
    'allow_percent', (v_doc ->> 'allow_percent')::integer,
    'approve_percent', (v_doc ->> 'approve_percent')::integer,
    'zones', (
      select jsonb_agg(jsonb_build_object(
               'zone', z.key, 'reached', z.key = any (v_reach), 'served', (z.value ->> 'on')::boolean, 'days', z.value -> 'days',
               'prices', (
                 select jsonb_agg(jsonb_build_object('size', s.size, 'speed', s.speed, 'reference_egp', (z.value -> s.size ->> s.i)::numeric,
                          'live_egp', p.live_egp, 'pending_egp', p.pending_egp, 'change_requested', coalesce(p.change_requested, false),
                          'request_note', p.request_note) order by s.n, s.i)
                   from (values (1, 'light', 0, 'normal'), (1, 'light', 1, 'fast'), (2, 'medium', 0, 'normal'), (2, 'medium', 1, 'fast'),
                                (3, 'heavy', 0, 'normal'), (3, 'heavy', 1, 'fast')) s(n, size, i, speed)
                   left join public.marketplace_seller_zone_prices p on p.seller_organization_id = p_organization_id
                        and p.zone = z.key and p.size = s.size and p.speed = s.speed)) order by z.key)
        from jsonb_each(v_doc -> 'zones') z));
end;
$$;

create or replace function public.marketplace_seller_self_delivery_request(p_organization_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform app.marketplace_assert_seller_writer(p_organization_id);
  if (select settings ->> 'self_delivery' from app.marketplace_payment_settings_current()) = 'none' then
    raise exception 'mp:self_delivery_not_allowed' using errcode = '23514';
  end if;
  insert into public.marketplace_seller_delivery_modes as t (seller_organization_id, request, requested_at)
  values (p_organization_id, 'asked', now())
  on conflict (seller_organization_id) do update set request = 'asked', requested_at = now()
   where t.request in ('none', 'refused');
  if found then
    perform app.marketplace_settings_event(p_organization_id, 'self_delivery_request', '{}'::jsonb);
  end if;
  return public.marketplace_seller_delivery_plan_get(p_organization_id);
end;
$$;

create or replace function public.marketplace_seller_delivery_mode_save(p_organization_id uuid, p_mode text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform app.marketplace_assert_seller_writer(p_organization_id);
  if p_mode is null or p_mode not in ('aladdin', 'self') then
    raise exception 'mp:delivery_mode_invalid' using errcode = '22023';
  end if;
  if p_mode = 'self' and not app.marketplace_self_delivery_allowed(p_organization_id) then
    raise exception 'mp:self_delivery_not_allowed' using errcode = '23514';
  end if;
  insert into public.marketplace_seller_delivery_modes as t (seller_organization_id, mode) values (p_organization_id, p_mode)
  on conflict (seller_organization_id) do update set mode = excluded.mode where t.mode <> excluded.mode;
  if found then
    perform app.marketplace_settings_event(p_organization_id, 'delivery_mode', jsonb_build_object('mode', p_mode));
  end if;
  return public.marketplace_seller_delivery_plan_get(p_organization_id);
end;
$$;

create or replace function public.marketplace_seller_zone_prices_save(p_organization_id uuid, p_prices jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_doc   jsonb;
  v_reach text[];
  v_fast  boolean;
  e       jsonb;
  v_name  text;
  v_seen  text[] := '{}';
  v_price numeric;
  v_ref   numeric;
  v_held  boolean;
  r       public.marketplace_seller_zone_prices;
  v_bad   text;
  v_log   jsonb := '[]'::jsonb;
begin
  perform app.marketplace_assert_seller_writer(p_organization_id);
  if p_prices is null or jsonb_typeof(p_prices) <> 'array' or jsonb_array_length(p_prices) not between 1 and 18 then
    raise exception 'mp:zone_price_invalid' using errcode = '22023';
  end if;
  if not app.marketplace_self_delivery_allowed(p_organization_id) then
    raise exception 'mp:self_delivery_not_allowed' using errcode = '23514';
  end if;
  -- one writer per showroom: the fast-below-normal check reads the rows of both speeds, and an admin may approve one meanwhile
  perform pg_advisory_xact_lock(hashtext('marketplace_zone_prices'), hashtext(p_organization_id::text));
  select settings into v_doc from app.marketplace_delivery_prices_current();
  v_fast := (v_doc ->> 'fast_enabled')::boolean and v_doc ->> 'fast_by' = 'all';
  v_reach := app.marketplace_delivery_reached_zones(p_organization_id);

  for e in select x from jsonb_array_elements(p_prices) x loop
    v_name := concat_ws('.', e ->> 'zone', e ->> 'size', e ->> 'speed');
    if v_name !~ '^z[123]\.(light|medium|heavy)\.(normal|fast)$' or v_name = any (v_seen) or not e ? 'price_egp'
       or not (e -> 'price_egp' = 'null'::jsonb or app.marketplace_whole_number(e -> 'price_egp', 0, 20000)) then
      raise exception 'mp:zone_price_invalid:%', v_name using errcode = '22023';
    end if;
    v_seen := v_seen || v_name;
    v_price := (e ->> 'price_egp')::numeric;
    select * into r from public.marketplace_seller_zone_prices p
     where p.seller_organization_id = p_organization_id and p.zone = e ->> 'zone' and p.size = e ->> 'size' and p.speed = e ->> 'speed';

    if v_price is null then
      delete from public.marketplace_seller_zone_prices p
       where p.seller_organization_id = p_organization_id and p.zone = e ->> 'zone' and p.size = e ->> 'size' and p.speed = e ->> 'speed';
      if r.zone is not null then
        v_log := v_log || jsonb_build_object('price', v_name, 'from', r.live_egp, 'to', null);
      end if;
      continue;
    end if;
    if not (e ->> 'zone' = any (v_reach)) then
      raise exception 'mp:zone_not_covered:%', v_name using errcode = '23514';
    end if;
    if e ->> 'speed' = 'fast' and not v_fast then
      raise exception 'mp:fast_not_offered' using errcode = '23514';
    end if;
    continue when v_price is not distinct from r.pending_egp or (v_price is not distinct from r.live_egp and r.pending_egp is null);

    v_ref := (v_doc #>> array['zones', e ->> 'zone', e ->> 'size', case e ->> 'speed' when 'fast' then '1' else '0' end])::numeric;
    -- a price that is not above one that already works, or that an admin accepted, never waits
    v_held := app.marketplace_price_grade(v_price, v_ref, (v_doc ->> 'allow_percent')::integer, (v_doc ->> 'approve_percent')::integer) = 'held'
              and v_price > coalesce(greatest(r.live_egp, r.approved_egp), -1);
    insert into public.marketplace_seller_zone_prices as t (seller_organization_id, zone, size, speed, live_egp, pending_egp)
    values (p_organization_id, e ->> 'zone', e ->> 'size', e ->> 'speed', case when not v_held then v_price end, case when v_held then v_price end)
    on conflict (seller_organization_id, zone, size, speed) do update set
      live_egp = case when v_held then t.live_egp else v_price end, pending_egp = case when v_held then v_price end,
      change_requested = false, request_note = null, revision = t.revision + 1;
    v_log := v_log || jsonb_build_object('price', v_name, 'from', r.live_egp, 'to', v_price, 'waiting', v_held);
  end loop;

  select n.zone || '.' || n.size into v_bad
    from public.marketplace_seller_zone_prices n
    join public.marketplace_seller_zone_prices f on f.seller_organization_id = n.seller_organization_id and f.zone = n.zone and f.size = n.size and f.speed = 'fast'
   where n.seller_organization_id = p_organization_id and n.speed = 'normal' and v_fast
     and coalesce(f.pending_egp, f.live_egp) < coalesce(n.pending_egp, n.live_egp)
   order by 1 limit 1;
  if v_bad is not null then
    raise exception 'mp:fast_below_normal:%', v_bad using errcode = '23514';
  end if;
  if v_log <> '[]'::jsonb then
    perform app.marketplace_settings_event(p_organization_id, 'zone_prices', jsonb_build_object('changes', v_log));
  end if;
  return public.marketplace_seller_delivery_plan_get(p_organization_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. The admin
-- ---------------------------------------------------------------------------
create or replace function app.marketplace_assert_delivery_reviewer(p_org uuid)
returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if not app.has_admin_permission('marketplace_delivery.review') then
    raise exception 'permission marketplace_delivery.review is required' using errcode = '42501';
  end if;
  if app.is_org_member(p_org) then
    raise exception 'you cannot review your own organization' using errcode = '42501';
  end if;
  return (select auth.uid());
end;
$$;

-- Proved = the confirmed sign-in e-mail, or the contact e-mail confirmed by its link, of someone who manages the organization.
create or replace function app.organization_email_is_confirmed(p_org uuid, p_email text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from public.memberships m
      join public.membership_capabilities c on c.membership_id = m.id and c.capability_key = 'org.manage'
      join public.users u on u.id = m.user_id and u.status not in ('suspended', 'deactivated')
     where m.organization_id = p_org and m.status = 'active'
       and (exists (select 1 from auth.users a
                     where a.id = m.user_id and a.email_confirmed_at is not null and lower(btrim(a.email)) = lower(btrim(p_email)))
            or exists (select 1 from app.contact_emails e
                        where e.user_id = m.user_id and e.status = 'verified' and e.email = lower(btrim(p_email)))));
$$;

create or replace function public.admin_marketplace_showroom_delivery()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_doc jsonb;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if not (app.has_admin_permission('marketplace_delivery.view') or app.has_admin_permission('marketplace_delivery.review')) then
    raise exception 'permission marketplace_delivery.view is required' using errcode = '42501';
  end if;
  select settings into v_doc from app.marketplace_delivery_prices_current();
  return jsonb_build_object(
    'in_use', app.marketplace_central_payment_on(),
    'self_delivery', (select settings ->> 'self_delivery' from app.marketplace_payment_settings_current()),
    'allow_percent', (v_doc ->> 'allow_percent')::integer,
    'approve_percent', (v_doc ->> 'approve_percent')::integer,
    'showrooms', coalesce((
      select jsonb_agg(jsonb_build_object(
               'organization_id', o.id, 'name', o.name, 'mode', coalesce(m.mode, 'aladdin'), 'effective', app.marketplace_delivery_mode(o.id),
               'request', coalesce(m.request, 'none'), 'requested_at', m.requested_at, 'reviewed_at', m.reviewed_at, 'review_note', m.review_note,
               'phone', case when app.organization_phone_is_confirmed(o.id, o.contact_phone) then o.contact_phone end,
               'email', o.contact_email, 'email_confirmed', app.organization_email_is_confirmed(o.id, o.contact_email),
               'prices', coalesce((
                 select jsonb_agg(jsonb_build_object(
                          'zone', p.zone, 'size', p.size, 'speed', p.speed, 'live_egp', p.live_egp, 'pending_egp', p.pending_egp, 'reference_egp', f.ref,
                          'percent', case when f.ref > 0 then round((coalesce(p.pending_egp, p.live_egp) - f.ref) * 100 / f.ref, 1) end,
                          'status', case when p.pending_egp is not null then 'waiting'
                                         when app.marketplace_price_grade(p.live_egp, f.ref, (v_doc ->> 'allow_percent')::integer, (v_doc ->> 'approve_percent')::integer) = 'fine' then 'fine'
                                         when p.live_egp <= p.approved_egp then 'accepted'
                                         else 'high' end,
                          'change_requested', p.change_requested, 'request_note', p.request_note, 'revision', p.revision, 'updated_at', p.updated_at)
                        order by p.zone, array_position(array['light', 'medium', 'heavy'], p.size), p.speed desc)
                   from public.marketplace_seller_zone_prices p
                  cross join lateral (select (v_doc #>> array['zones', p.zone, p.size, case p.speed when 'fast' then '1' else '0' end])::numeric as ref) f
                  where p.seller_organization_id = o.id), '[]'::jsonb))
             order by (m.request = 'asked') desc nulls last, o.name, o.id)
        from public.organizations o
        left join public.marketplace_seller_delivery_modes m on m.seller_organization_id = o.id
       where o.deleted_at is null
         and (m.request in ('asked', 'approved', 'refused') or m.mode = 'self'
              or exists (select 1 from public.marketplace_seller_zone_prices p where p.seller_organization_id = o.id))), '[]'::jsonb));
end;
$$;

create or replace function public.admin_marketplace_self_delivery_review(p_organization_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := app.marketplace_assert_delivery_reviewer(p_organization_id);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_to   text := case when p_approve then 'approved' else 'refused' end;
begin
  if p_approve is null then
    raise exception 'mp:review_invalid' using errcode = '22023';
  end if;
  if not p_approve then
    v_note := app.site_content_reason(p_note); -- the showroom reads why
  elsif char_length(v_note) > 500 then
    raise exception 'a reason of 3-500 characters is required' using errcode = '22023';
  end if;
  update public.marketplace_seller_delivery_modes m
     set request = v_to, reviewed_by = v_uid, reviewed_at = now(), review_note = v_note
   where m.seller_organization_id = p_organization_id and m.request <> v_to and (m.request <> 'none' or m.mode = 'self');
  if not found then
    raise exception 'mp:stale_review' using errcode = '23514';
  end if;
  perform app.marketplace_settings_event(p_organization_id, 'self_delivery_review', jsonb_build_object('decision', v_to, 'note', v_note));
  perform app.marketplace_delivery_notify(p_organization_id, 'marketplace.delivery.self_' || v_to, jsonb_build_object('message', coalesce(v_note, '')), '{}', '{}');
end;
$$;

create or replace function public.admin_marketplace_zone_price_review(p_organization_id uuid, p_zone text, p_size text, p_speed text,
                                                                      p_revision integer, p_action text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r      public.marketplace_seller_zone_prices;
  v_note text;
begin
  perform app.marketplace_assert_delivery_reviewer(p_organization_id);
  if p_action is null or p_action not in ('approve', 'ask_change') then
    raise exception 'mp:review_invalid' using errcode = '22023';
  end if;
  if p_action = 'ask_change' then
    v_note := app.site_content_reason(p_note);
  end if;
  perform pg_advisory_xact_lock(hashtext('marketplace_zone_prices'), hashtext(p_organization_id::text));
  select * into r from public.marketplace_seller_zone_prices p
   where p.seller_organization_id = p_organization_id and p.zone = p_zone and p.size = p_size and p.speed = p_speed;
  -- the admin decides on the price they saw: the showroom may have changed it since
  if r.revision is distinct from p_revision or r.revision is null or (p_action = 'approve' and r.pending_egp is null) then
    raise exception 'mp:stale_review' using errcode = '23514';
  end if;
  update public.marketplace_seller_zone_prices p set
    live_egp = case p_action when 'approve' then p.pending_egp else p.live_egp end,
    approved_egp = case p_action when 'approve' then p.pending_egp else p.approved_egp end,
    pending_egp = case p_action when 'approve' then null else p.pending_egp end,
    change_requested = p_action = 'ask_change', request_note = v_note, revision = p.revision + 1
   where p.seller_organization_id = p_organization_id and p.zone = p_zone and p.size = p_size and p.speed = p_speed;
  perform app.marketplace_settings_event(p_organization_id, 'zone_price_review', jsonb_build_object(
    'price', concat_ws('.', p_zone, p_size, p_speed), 'action', p_action, 'amount', coalesce(r.pending_egp, r.live_egp), 'note', v_note));
  perform app.marketplace_delivery_notify(p_organization_id,
    case p_action when 'approve' then 'marketplace.delivery.price_approved' else 'marketplace.delivery.price_change_asked' end,
    jsonb_build_object('price', trim_scale(coalesce(r.pending_egp, r.live_egp))::text, 'message', coalesce(v_note, '')),
    jsonb_build_object('price_name', app.marketplace_delivery_price_name(p_zone, p_size, p_speed, true)),
    jsonb_build_object('price_name', app.marketplace_delivery_price_name(p_zone, p_size, p_speed, false)));
end;
$$;

revoke all on function app.organization_email_is_confirmed(uuid, text), app.marketplace_self_delivery_allowed(uuid), app.marketplace_delivery_mode(uuid),
  app.marketplace_price_grade(numeric, numeric, integer, integer), app.marketplace_delivery_reached_zones(uuid),
  app.marketplace_delivery_price_name(text, text, text, boolean), app.marketplace_delivery_notify(uuid, text, jsonb, jsonb, jsonb),
  app.marketplace_assert_delivery_reviewer(uuid),
  public.marketplace_seller_delivery_plan_get(uuid), public.marketplace_seller_self_delivery_request(uuid),
  public.marketplace_seller_delivery_mode_save(uuid, text), public.marketplace_seller_zone_prices_save(uuid, jsonb),
  public.admin_marketplace_showroom_delivery(), public.admin_marketplace_self_delivery_review(uuid, boolean, text),
  public.admin_marketplace_zone_price_review(uuid, text, text, text, integer, text, text)
  from public, anon, authenticated, service_role;
grant execute on function
  public.marketplace_seller_delivery_plan_get(uuid), public.marketplace_seller_self_delivery_request(uuid),
  public.marketplace_seller_delivery_mode_save(uuid, text), public.marketplace_seller_zone_prices_save(uuid, jsonb),
  public.admin_marketplace_showroom_delivery(), public.admin_marketplace_self_delivery_review(uuid, boolean, text),
  public.admin_marketplace_zone_price_review(uuid, text, text, text, integer, text, text)
  to authenticated;
