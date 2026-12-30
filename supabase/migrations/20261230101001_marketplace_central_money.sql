-- The money of an order paid to Aladdin (ADR-0046): who gets what when it is delivered, refused or returned, and when a showroom is paid.
--
-- WHAT
--   1. Facts of an order: its own terms, who delivers it, its commission, its payday.
--   2. The three ledger events: app.marketplace_order_settle (delivered), app.marketplace_refund_post (refused or returned),
--      app.marketplace_refund_sent (the buyer has the money). The numbers come from app.marketplace_refund_quote.
--   3. Couriers and their jobs: tables only. The delivery stage writes them.
--   4. Checkout asks two questions before it offers cash, and tells the buyer what a change of mind would cost.
--   5. The order document gains "money" and "handover".
--
-- Nothing here calls the ledger events yet: the delivery, accounts and returns stages do. Orders paid to the showroom are not touched.
-- The functions named "hook" answer "nothing" here and are replaced by the stage that owns them.

create or replace function pg_temp.patch_central_money(p_fn regprocedure, p_old text, p_new text)
returns void language plpgsql as $f$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
begin
  if length(v_def) - length(replace(v_def, p_old, '')) <> length(p_old) then
    raise exception 'patch of %: expected exactly one match of "%"', p_fn, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$f$;

-- ---------------------------------------------------------------------------
-- 1. Facts of an order
-- ---------------------------------------------------------------------------
create function app.marketplace_order_terms(p_order public.marketplace_orders)
returns jsonb language sql stable security definer set search_path = '' as $$
  select v.settings from public.marketplace_payment_settings_versions v where v.version = p_order.payment_terms_version;
$$;
comment on function app.marketplace_order_terms(public.marketplace_orders) is
  'The payment settings an order was placed with. Null for an order paid to the showroom.';

create function app.marketplace_order_carrier(p_order public.marketplace_orders)
returns text language sql immutable set search_path = '' as $$
  select case when p_order.fulfilment = 'pickup' then 'pickup' when p_order.delivery_basis ->> 'mode' = 'self' then 'seller' else 'aladdin' end;
$$;
comment on function app.marketplace_order_carrier(public.marketplace_orders) is 'Who takes the order to the buyer: aladdin, seller, or pickup (nobody).';

create function app.marketplace_order_commission(p_order public.marketplace_orders, p_products_egp numeric)
returns numeric language sql stable security definer set search_path = '' as $$
  select round(p_products_egp * (app.marketplace_order_terms(p_order) ->> 'commission_percent')::numeric / 100, 2);
$$;

-- What the showroom promised to pay for: its free-delivery offer, carried by Aladdin's courier.
create function app.marketplace_order_offered_delivery(p_order public.marketplace_orders)
returns numeric language sql immutable set search_path = '' as $$
  select case when p_order.fulfilment = 'delivery' and p_order.delivery_basis ->> 'mode' = 'aladdin' and p_order.delivery_basis ->> 'borne_by' = 'seller'
              then coalesce((p_order.delivery_basis ->> 'normal_egp')::numeric, 0) else 0 end;
$$;

create function app.marketplace_payday(p_delivered_at timestamptz, p_terms jsonb)
returns date language plpgsql immutable set search_path = '' as $$
declare
  v_day date := (p_delivered_at at time zone 'Africa/Cairo')::date + (p_terms ->> 'hold_days')::integer + 1;
begin
  while not case p_terms ->> 'payout_cycle'
              when 'weekly_thursday' then extract(dow from v_day) = 4
              when 'twice_monthly' then extract(day from v_day) in (1, 15)
              when 'monthly' then extract(day from v_day) = 1
              else true end loop
    v_day := v_day + 1;
  end loop;
  return v_day;
end;
$$;
comment on function app.marketplace_payday(timestamptz, jsonb) is 'The first account day after the holding period of an order delivered at this moment (Cairo dates).';

create function app.marketplace_order_open_case(p_order uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.marketplace_return_requests r where r.order_id = p_order
                  and (r.status in ('requested', 'approved', 'in_transit', 'received') or r.in_admin_queue))
      or exists (select 1 from public.marketplace_payment_complaints c where c.order_id = p_order and c.state in ('open', 'under_review'));
$$;
comment on function app.marketplace_order_open_case(uuid) is 'A return or a complaint is still open: the order''s money is not paid out.';

-- ---------------------------------------------------------------------------
-- 2. The ledger events
-- ---------------------------------------------------------------------------
-- Drops lines of zero, which the ledger refuses, then posts.
create function app.marketplace_money_post(p_kind text, p_order uuid, p_key text, p_lines jsonb, p_actor uuid, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_lines jsonb := (select jsonb_agg(jsonb_strip_nulls(l) order by n) from jsonb_array_elements(p_lines) with ordinality x(l, n)
                     where (l ->> 'amount')::numeric <> 0);
begin
  if v_lines is null then
    return null;
  end if;
  return app.marketplace_ledger_post(p_kind, p_order, p_key, v_lines, p_actor, p_note);
end;
$$;

create function app.marketplace_order_share(p_order public.marketplace_orders)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
      'products_egp', p_order.subtotal_egp, 'commission_percent', (t.terms ->> 'commission_percent')::numeric, 'commission_egp', c.fee,
      'delivered_by', t.carrier, 'delivery_egp', t.own_fee, 'free_delivery_egp', t.offered,
      'share_egp', p_order.subtotal_egp - c.fee + t.own_fee - t.offered,
      'cash_by_seller_egp', t.cash, 'net_egp', p_order.subtotal_egp - c.fee + t.own_fee - t.offered - t.cash)
    from (select app.marketplace_order_terms(p_order) as terms, app.marketplace_order_carrier(p_order) as carrier,
                 app.marketplace_order_offered_delivery(p_order) as offered,
                 case when app.marketplace_order_carrier(p_order) = 'seller' then p_order.delivery_fee_egp else 0 end as own_fee,
                 case when app.marketplace_order_carrier(p_order) = 'seller' then coalesce(p_order.balance_due_egp, 0) else 0 end as cash) t,
         lateral (select app.marketplace_order_commission(p_order, p_order.subtotal_egp) as fee) c
   where p_order.payment_terms_version is not null;
$$;
comment on function app.marketplace_order_share(public.marketplace_orders) is
  'What a delivered order gives its showroom: products - commission + its own delivery fee - the free delivery it offered. net_egp also takes off the cash it collected; below zero it owes Aladdin.';

create function app.marketplace_order_settle(p_order uuid, p_courier uuid, p_actor uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o       public.marketplace_orders;
  v_share jsonb;
  v_cash  numeric;
begin
  select * into o from public.marketplace_orders where id = p_order for update;
  if not found or o.payment_terms_version is null or o.status <> 'delivered' then
    raise exception 'mp:invalid_transition' using errcode = '23514';
  end if;
  v_share := app.marketplace_order_share(o);
  v_cash := coalesce(o.balance_due_egp, 0);
  if v_cash > 0 and v_share ->> 'delivered_by' <> 'seller' and p_courier is null then
    raise exception 'mp:courier_required' using errcode = '23514';
  end if;
  perform app.marketplace_money_post('cash_collect', o.id, 'cash:' || o.id, jsonb_build_array(
    case when v_share ->> 'delivered_by' = 'seller' then jsonb_build_object('account', 'seller_payable', 'seller', o.seller_organization_id, 'amount', v_cash)
         else jsonb_build_object('account', 'courier_cash', 'courier', p_courier, 'amount', v_cash) end,
    jsonb_build_object('account', 'buyer_held', 'amount', -v_cash)), p_actor, null);
  perform app.marketplace_money_post('settle', o.id, 'settle:' || o.id, jsonb_build_array(
    jsonb_build_object('account', 'buyer_held', 'amount', o.total_egp),
    jsonb_build_object('account', 'seller_payable', 'seller', o.seller_organization_id, 'amount', -(v_share ->> 'share_egp')::numeric),
    jsonb_build_object('account', 'commission_income', 'amount', -(v_share ->> 'commission_egp')::numeric),
    jsonb_build_object('account', 'delivery_income',
      'amount', -(o.delivery_fee_egp - (v_share ->> 'delivery_egp')::numeric + (v_share ->> 'free_delivery_egp')::numeric))), p_actor, null);
end;
$$;
comment on function app.marketplace_order_settle(uuid, uuid, uuid) is
  'The order was handed over: records its cash on whoever took it and shares the total between the showroom and Aladdin. Safe to repeat.';

-- p_reason: refused (before delivery) | change_mind | defect | damage | late (a return). p_return null = every unit.
create function app.marketplace_refund_quote(p_order uuid, p_return uuid, p_reason text, p_full boolean default false, p_bearer text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  o          public.marketplace_orders;
  t          jsonb;
  v_carrier  text;
  v_products numeric;          -- the returned products
  v_before   numeric := 0;     -- products returned earlier: commission is rounded on the running total
  v_whole    boolean := true;
  v_delivery numeric;          -- the delivery fee this refund is about
  v_back     numeric := 0;     -- return shipping, at the normal price even for a fast order
  v_paid     numeric;
  v_rule     numeric;
  v_deduct   numeric;
  v_bearer   text;
begin
  select * into o from public.marketplace_orders where id = p_order;
  if not found or o.payment_terms_version is null or p_reason is null
     or p_reason not in ('refused', 'change_mind', 'defect', 'damage', 'late') or (p_reason = 'refused' and p_return is not null)
     or coalesce(p_bearer, 'seller') not in ('seller', 'aladdin') then
    raise exception 'mp:invalid_payload' using errcode = '22023';
  end if;
  t := app.marketplace_order_terms(o);
  v_carrier := app.marketplace_order_carrier(o);
  v_products := o.subtotal_egp;
  if p_return is not null then
    select coalesce(sum(i.unit_price_egp * ri.quantity), 0), not exists (
             select 1 from public.marketplace_order_items oi where oi.order_id = o.id
              and oi.quantity > coalesce((select x.quantity from public.marketplace_return_items x where x.return_id = p_return and x.order_item_id = oi.id), 0))
      into v_products, v_whole
      from public.marketplace_return_items ri join public.marketplace_order_items i on i.id = ri.order_item_id
     where ri.return_id = p_return and i.order_id = o.id;
    select coalesce(sum(i.unit_price_egp * ri.quantity), 0) into v_before
      from public.marketplace_return_items ri join public.marketplace_order_items i on i.id = ri.order_item_id
     where i.order_id = o.id and ri.return_id <> p_return
       and exists (select 1 from public.marketplace_ledger_transactions l where l.order_id = o.id and l.kind = 'return' and l.idempotency_key like 'return:' || ri.return_id || '%');
  end if;
  v_delivery := case when v_whole then o.delivery_fee_egp else 0 end;
  if p_reason = 'refused' then
    v_paid := coalesce(o.paid_now_egp, 0);
    v_rule := v_delivery;
    v_bearer := t ->> 'refused_bearer';
  else
    if v_carrier <> 'pickup' then
      v_back := coalesce((o.delivery_basis ->> 'normal_egp')::numeric, 0);
    end if;
    v_paid := v_products + v_delivery;
    v_rule := case when p_reason <> 'change_mind' then 0
                   else case t ->> 'change_mind_deduct' when 'both' then v_delivery + v_back when 'return_only' then v_back else 0 end end;
    v_bearer := case p_reason when 'change_mind' then t ->> 'change_mind_bearer' when 'defect' then t ->> 'defect_bearer'
                              when 'damage' then t ->> 'damage_bearer' else 'carrier' end;
  end if;
  v_deduct := case when p_full then 0 else least(v_rule, v_paid) end;
  v_bearer := coalesce(p_bearer, case when v_bearer = 'carrier' then case v_carrier when 'seller' then 'seller' else 'aladdin' end else v_bearer end);
  return jsonb_build_object(
    'reason', p_reason, 'carrier', v_carrier, 'products_egp', case when p_reason = 'refused' then 0 else v_products end,
    'commission_egp', case when p_reason = 'refused' then 0
      else app.marketplace_order_commission(o, v_before + v_products) - app.marketplace_order_commission(o, v_before) end,
    'delivery_egp', v_delivery, 'return_shipping_egp', v_back, 'paid_egp', v_paid, 'deducted_egp', v_deduct, 'refund_egp', v_paid - v_deduct,
    'rule_deduction_egp', least(v_rule, v_paid),
    'bearer', v_bearer, 'borne_egp', v_delivery + v_back - v_deduct, 'full', p_full);
end;
$$;
comment on function app.marketplace_refund_quote(uuid, uuid, text, boolean, text) is
  'What a buyer gets back and who pays the shipping the buyer did not. p_full and p_bearer are the one-order exception; it can only add to the refund.';

create function app.marketplace_refund_post(p_order uuid, p_return uuid, p_reason text, p_full boolean, p_bearer text, p_key text, p_actor uuid, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o         public.marketplace_orders;
  q         jsonb;
  v_own     boolean;
  v_deduct  numeric;
  v_borne   numeric;
  v_seller  numeric;           -- + the showroom loses, - it gains
  v_aladdin numeric;           -- shipping Aladdin decided to pay
  v_service numeric;           -- delivery_income
  v_offered numeric;
begin
  select * into o from public.marketplace_orders where id = p_order for update;
  q := app.marketplace_refund_quote(p_order, p_return, p_reason, p_full, p_bearer);
  v_own := q ->> 'carrier' = 'seller';
  v_deduct := (q ->> 'deducted_egp')::numeric;
  v_borne := (q ->> 'borne_egp')::numeric;
  v_aladdin := case when q ->> 'bearer' = 'aladdin' then v_borne else 0 end;
  if p_reason = 'refused' then
    -- nothing was shared yet: only the delivery is paid for. An offered free delivery stays on the showroom that offered it.
    v_offered := app.marketplace_order_offered_delivery(o);
    v_seller := case when v_own then -v_deduct - v_aladdin else v_borne - v_aladdin + v_offered end;
    v_service := case when v_own then 0 else -(q ->> 'delivery_egp')::numeric - v_offered end;
    perform app.marketplace_money_post('refused', o.id, p_key, jsonb_build_array(
      jsonb_build_object('account', 'buyer_held', 'amount', v_deduct),
      jsonb_build_object('account', 'seller_payable', 'seller', o.seller_organization_id, 'amount', v_seller),
      jsonb_build_object('account', 'delivery_income', 'amount', v_service),
      jsonb_build_object('account', 'shipping_cost', 'amount', v_aladdin)), p_actor, p_note);
  else
    v_seller := (q ->> 'products_egp')::numeric - (q ->> 'commission_egp')::numeric
              + case when v_own then (q ->> 'delivery_egp')::numeric - v_deduct - v_aladdin else v_borne - v_aladdin end;
    v_service := case when v_own then 0 else -(q ->> 'return_shipping_egp')::numeric end;
    perform app.marketplace_money_post('return', o.id, p_key, jsonb_build_array(
      jsonb_build_object('account', 'buyer_held', 'amount', -(q ->> 'refund_egp')::numeric),
      jsonb_build_object('account', 'seller_payable', 'seller', o.seller_organization_id, 'amount', v_seller),
      jsonb_build_object('account', 'commission_income', 'amount', (q ->> 'commission_egp')::numeric),
      jsonb_build_object('account', 'delivery_income', 'amount', v_service),
      jsonb_build_object('account', 'shipping_cost', 'amount', v_aladdin)), p_actor, p_note);
  end if;
  return q;
end;
$$;
comment on function app.marketplace_refund_post(uuid, uuid, text, boolean, text, text, uuid, text) is
  'Records a refused order (key refused:<order>) or a returned part (key return:<return>[:n]). Afterwards buyer_held of the order is exactly what the buyer must still get.';

create function app.marketplace_refund_sent(p_order uuid, p_key text, p_amount numeric, p_by_seller boolean, p_actor uuid, p_note text)
returns uuid language sql security definer set search_path = '' as $$
  select app.marketplace_money_post('refund', o.id, p_key, jsonb_build_array(
           jsonb_build_object('account', 'buyer_held', 'amount', p_amount),
           case when p_by_seller then jsonb_build_object('account', 'seller_payable', 'seller', o.seller_organization_id, 'amount', -p_amount)
                else jsonb_build_object('account', 'platform_cash', 'amount', -p_amount) end), p_actor, p_note)
    from public.marketplace_orders o where o.id = p_order;
$$;
comment on function app.marketplace_refund_sent(uuid, text, numeric, boolean, uuid, text) is 'The buyer has the money: from Aladdin''s account, or from the cash the showroom holds.';

create function app.marketplace_order_buyer_held(p_order uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(-sum(e.amount_egp), 0) from public.marketplace_ledger_entries e
    join public.marketplace_ledger_transactions t on t.id = e.transaction_id where t.order_id = p_order and e.account = 'buyer_held';
$$;
comment on function app.marketplace_order_buyer_held(uuid) is 'Money of this order that is still the buyer''s.';

create function app.marketplace_order_seller_net(p_order uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(-sum(e.amount_egp), 0) from public.marketplace_ledger_entries e
    join public.marketplace_ledger_transactions t on t.id = e.transaction_id where t.order_id = p_order and e.account = 'seller_payable';
$$;
comment on function app.marketplace_order_seller_net(uuid) is
  'What this order gives its showroom in total (+) or takes from it (-). Account transfers carry no order, so they are not in it.';

-- ---------------------------------------------------------------------------
-- 3. Couriers and jobs
-- ---------------------------------------------------------------------------
create table public.marketplace_couriers (
  user_id      uuid primary key references public.users (id) on delete restrict,
  display_name text not null,
  phone_e164   text,
  is_active    boolean not null default true,
  added_by     uuid references public.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  constraint ck_mp_couriers_name check (char_length(display_name) between 2 and 100),
  constraint ck_mp_couriers_phone check (phone_e164 is null or phone_e164 ~ '^\+[0-9]{8,15}$')
);
comment on table public.marketplace_couriers is 'Aladdin''s couriers. Added by an admin; not a public account type.';

create table public.marketplace_courier_jobs (
  id              uuid primary key default gen_random_uuid(),
  kind            text not null,
  order_id        uuid not null references public.marketplace_orders (id) on delete restrict,
  return_id       uuid references public.marketplace_return_requests (id) on delete restrict,
  courier_user_id uuid not null references public.marketplace_couriers (user_id) on delete restrict,
  state           text not null default 'assigned',
  attempts        smallint not null default 0,
  next_attempt_on date,
  fail_reason     text,
  assigned_by     uuid references public.users (id) on delete set null,
  assigned_at     timestamptz not null default now(),
  picked_up_at    timestamptz,
  closed_at       timestamptz,
  constraint ck_mp_jobs_kind check (kind in ('delivery', 'return') and (kind = 'return') = (return_id is not null)),
  constraint ck_mp_jobs_state check (state in ('assigned', 'picked_up', 'bringing_back', 'done', 'failed', 'cancelled')
    and (state in ('done', 'failed', 'cancelled')) = (closed_at is not null)),
  constraint ck_mp_jobs_attempts check (attempts between 0 and 10),
  constraint ck_mp_jobs_reason check (fail_reason is null or fail_reason in ('no_answer', 'refused', 'not_received'))
);
comment on table public.marketplace_courier_jobs is
  'One trip of a courier: an order to its buyer (delivery) or goods back to the showroom (return). bringing_back: a refused order on its way to the showroom.';
create unique index uq_mp_jobs_open_delivery on public.marketplace_courier_jobs (order_id) where kind = 'delivery' and closed_at is null;
create unique index uq_mp_jobs_open_return on public.marketplace_courier_jobs (return_id) where kind = 'return' and closed_at is null;
create index ix_mp_jobs_courier_open on public.marketplace_courier_jobs (courier_user_id, assigned_at) where closed_at is null;
create index ix_mp_jobs_order on public.marketplace_courier_jobs (order_id);

alter table public.marketplace_couriers enable row level security;
alter table public.marketplace_courier_jobs enable row level security;
revoke all on public.marketplace_couriers, public.marketplace_courier_jobs from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Hooks (each is replaced, with the same signature, by the stage that owns it)
-- ---------------------------------------------------------------------------
create function app.marketplace_showroom_stop(p_org uuid)
returns text language sql stable security definer set search_path = '' as $$ select null::text $$;
comment on function app.marketplace_showroom_stop(uuid) is 'Hook of the accounts stage: null, "cash" or "all" for a showroom that owes Aladdin too much or for too long.';

create function app.marketplace_buyer_cash_stopped(p_buyer uuid)
returns boolean language sql stable security definer set search_path = '' as $$ select false $$;
comment on function app.marketplace_buyer_cash_stopped(uuid) is 'Hook of the returns stage: the buyer refused too many cash orders.';

create function app.marketplace_return_courier_step(p_return uuid, p_step text, p_actor uuid)
returns void language sql security definer set search_path = '' as $$ select null::void $$;
comment on function app.marketplace_return_courier_step(uuid, text, uuid) is
  'Hook of the returns stage, called by the delivery stage for a return job: picked_up (from the buyer) or done (at the showroom).';

create function app.marketplace_order_refused(p_order uuid, p_actor uuid)
returns void language sql security definer set search_path = '' as $$ select null::void $$;
comment on function app.marketplace_order_refused(uuid, uuid) is
  'Hook of the returns stage, called by the delivery stage when an undelivered order is back at the showroom (status returned).';

create function app.marketplace_order_handover_json(p_order uuid, p_for text)
returns jsonb language sql stable security definer set search_path = '' as $$ select null::jsonb $$;
comment on function app.marketplace_order_handover_json(uuid, text) is 'Hook of the delivery stage: the "handover" part of the order document.';

create function app.marketplace_order_money_json(p_order uuid, p_for text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  o public.marketplace_orders;
  q jsonb;
begin
  select * into o from public.marketplace_orders where id = p_order;
  if not found or o.payment_terms_version is null then
    return null;
  end if;
  if p_for = 'buyer' then
    q := app.marketplace_refund_quote(o.id, null, 'change_mind');
    return jsonb_build_object('change_mind', jsonb_build_object('refund_egp', q -> 'refund_egp', 'deducted_egp', q -> 'deducted_egp',
      'return_shipping_egp', least((q ->> 'return_shipping_egp')::numeric, (q ->> 'deducted_egp')::numeric)));
  end if;
  return jsonb_build_object('share', app.marketplace_order_share(o),
    'pay_on', case when o.delivered_at is not null then app.marketplace_payday(o.delivered_at, app.marketplace_order_terms(o)) end);
end;
$$;
comment on function app.marketplace_order_money_json(uuid, text) is 'The "money" part of the order document: the showroom''s share, or what a change of mind would cost the buyer.';

select pg_temp.patch_central_money('app.marketplace_order_document_v2(uuid, text)',
  E'    ''return_window'', app.marketplace_order_return_window(o.id),',
  E'    ''money'', app.marketplace_order_money_json(o.id, p_for),\n    ''handover'', app.marketplace_order_handover_json(o.id, p_for),\n'
  || E'    ''return_window'', app.marketplace_order_return_window(o.id),');

-- ---------------------------------------------------------------------------
-- 5. Checkout
-- ---------------------------------------------------------------------------
select pg_temp.patch_central_money('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  E'  if cardinality(app.marketplace_seller_commerce_missing(v_seller)) > 0 then',
  E'  if cardinality(app.marketplace_seller_commerce_missing(v_seller)) > 0 or v_central and app.marketplace_showroom_stop(v_seller) is not distinct from ''all'' then');
select pg_temp.patch_central_money('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  E'    s.cod_enabled := p_fulfilment = ''delivery'';',
  E'    s.cod_enabled := p_fulfilment = ''delivery'' and app.marketplace_showroom_stop(v_seller) is null and not app.marketplace_buyer_cash_stopped(p_buyer);');
-- a deposit leaves the rest in cash, so it stops with the showroom's cash
select pg_temp.patch_central_money('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  E'and (v_ps.settings ->> ''deposit_enabled'')::boolean;',
  E'and (v_ps.settings ->> ''deposit_enabled'')::boolean and app.marketplace_showroom_stop(v_seller) is null;');
select pg_temp.patch_central_money('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  E'jsonb_build_object(''payee'', ''aladdin'') else',
  E'jsonb_build_object(''payee'', ''aladdin'', ''change_mind'', jsonb_build_object(\n'
  || E'        ''delivery_egp'', case when v_ps.settings ->> ''change_mind_deduct'' = ''both'' then v_fee else 0 end,\n'
  || E'        ''return_shipping_egp'', case when v_ps.settings ->> ''change_mind_deduct'' = ''none'' then 0 else coalesce((v_calc -> ''basis'' ->> ''normal_egp'')::numeric, 0) end)) else');

-- ---------------------------------------------------------------------------
-- 6. Closed to every client role
-- ---------------------------------------------------------------------------
revoke all on function app.marketplace_order_terms(public.marketplace_orders), app.marketplace_order_carrier(public.marketplace_orders),
  app.marketplace_order_commission(public.marketplace_orders, numeric), app.marketplace_order_offered_delivery(public.marketplace_orders),
  app.marketplace_payday(timestamptz, jsonb), app.marketplace_order_open_case(uuid),
  app.marketplace_money_post(text, uuid, text, jsonb, uuid, text), app.marketplace_order_share(public.marketplace_orders),
  app.marketplace_order_settle(uuid, uuid, uuid), app.marketplace_refund_quote(uuid, uuid, text, boolean, text),
  app.marketplace_refund_post(uuid, uuid, text, boolean, text, text, uuid, text), app.marketplace_refund_sent(uuid, text, numeric, boolean, uuid, text),
  app.marketplace_order_buyer_held(uuid), app.marketplace_order_seller_net(uuid), app.marketplace_showroom_stop(uuid),
  app.marketplace_buyer_cash_stopped(uuid), app.marketplace_return_courier_step(uuid, text, uuid), app.marketplace_order_refused(uuid, uuid),
  app.marketplace_order_handover_json(uuid, text), app.marketplace_order_money_json(uuid, text)
  from public, anon, authenticated, service_role;
