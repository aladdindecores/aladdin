-- Returns and refunds of orders paid to Aladdin (ADR-0046, stage 6).
--
-- WHAT
--   1. A return carries money_reason: why it came back, which decides the refund. "Delivered late" is a new reason.
--   2. public.marketplace_buyer_refunds: the money one refused order or one return gives back, until it was sent.
--   3. The hooks of the delivery stage: a refused order, a courier collecting a return, a buyer whose cash is stopped.
--   4. The admin sends the money, and may make an exception for one order before that. It never lowers a refund.
--   5. The return flow for these orders: no partial offers, an exchange only for a defect or damage, no "I shipped it"
--      (whoever delivered the order collects it), and the exact refund before the buyer sends the request.
--
-- Every amount comes from app.marketplace_refund_quote. A return with money_reason null belongs to an order paid to the showroom and
-- keeps the old flow in every function below.

create or replace function pg_temp.patch_central_refunds(p_fn regprocedure, p_old text, p_new text)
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
-- 1. Why it came back
-- ---------------------------------------------------------------------------
insert into public.marketplace_seller_message_presets (id, action, label_ar, label_en, text_ar, text_en, sort_order)
values ('5f0c2b7e-6d1a-4c39-9a52-0e7d4b8c1f60', 'return_reason', 'وصل الطلب متأخرًا', 'It arrived late',
        'وصل الطلب بعد الموعد المحدد له.', 'The order arrived after its promised date.', 70);

create function app.marketplace_return_reason_is_late(p_preset uuid)
returns boolean language sql immutable set search_path = '' as $$ select p_preset is not distinct from '5f0c2b7e-6d1a-4c39-9a52-0e7d4b8c1f60'::uuid $$;
comment on function app.marketplace_return_reason_is_late(uuid) is 'The "delivered late" reason. Only for an order paid to Aladdin that was late.';

create function app.marketplace_return_money_reason(p_preset uuid, p_claim text, p_transit_damage boolean)
returns text language sql immutable set search_path = '' as $$
  select case when app.marketplace_return_reason_is_late(p_preset) then 'late' when p_transit_damage then 'damage'
              when p_claim = 'defect' then 'defect' else 'change_mind' end;
$$;

create function app.marketplace_order_was_late(p_order public.marketplace_orders)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_order.payment_terms_version is not null and p_order.fulfilment = 'delivery'
    and (p_order.delivered_at at time zone 'Africa/Cairo')::date > p_order.delivery_estimate_latest, false);
$$;

alter table public.marketplace_return_requests add column money_reason text,
  add constraint ck_mp_returns_money_reason check (money_reason in ('change_mind', 'defect', 'damage', 'late'));
comment on column public.marketplace_return_requests.money_reason is
  'Orders paid to Aladdin only: what decides the refund and who pays the shipping. Null: the showroom refunds the buyer itself.';
update public.marketplace_return_requests r
   set money_reason = app.marketplace_return_money_reason(r.reason_preset_id, r.claim_type, r.transit_damage)
  from public.marketplace_orders o where o.id = r.order_id and o.payment_terms_version is not null;

-- ---------------------------------------------------------------------------
-- 2. The refund of one refused order or one return
-- ---------------------------------------------------------------------------
create table public.marketplace_buyer_refunds (
  id               uuid primary key default gen_random_uuid(),
  order_id         uuid not null references public.marketplace_orders (id) on delete restrict,
  return_id        uuid unique references public.marketplace_return_requests (id) on delete restrict,
  reason           text not null,
  refund_egp       numeric(12, 2) not null,
  seller_cash_egp  numeric(12, 2) not null default 0,
  seller_sends     boolean not null default false,
  full_refund      boolean not null default false,
  bearer           text,
  exception_reason text,
  exception_by     uuid references public.users (id) on delete set null,
  exception_at     timestamptz,
  posts            smallint not null default 1,
  due_at           timestamptz not null,
  sent_at          timestamptz,
  sent_by          uuid references public.users (id) on delete set null,
  reference        text,
  seller_sent_at   timestamptz,
  seller_sent_by   uuid references public.users (id) on delete set null,
  seller_reference text,
  closed_at        timestamptz,
  created_at       timestamptz not null default now(),
  constraint ck_mp_refunds_reason check (reason in ('refused', 'change_mind', 'defect', 'damage', 'late') and (reason = 'refused') = (return_id is null)),
  constraint ck_mp_refunds_amounts check (refund_egp >= 0 and seller_cash_egp between 0 and refund_egp),
  constraint ck_mp_refunds_seller check (not seller_sends or seller_cash_egp > 0),
  constraint ck_mp_refunds_bearer check (bearer is null or bearer in ('seller', 'aladdin')),
  constraint ck_mp_refunds_exception check ((exception_at is null) = (exception_reason is null) and char_length(exception_reason) between 3 and 300),
  constraint ck_mp_refunds_reference check (char_length(reference) between 3 and 200 and char_length(seller_reference) between 3 and 200)
);
comment on table public.marketplace_buyer_refunds is 'What Aladdin gives a buyer back for a refused order or a return, until the money was sent. The ledger holds the entries.';
comment on column public.marketplace_buyer_refunds.seller_cash_egp is 'The part of the refund that the showroom collected in cash.';
comment on column public.marketplace_buyer_refunds.seller_sends is 'The showroom transfers that part to the buyer itself (setting cash_refund_by). Otherwise Aladdin sends all of it.';
create unique index uq_mp_refunds_refused_order on public.marketplace_buyer_refunds (order_id) where return_id is null;
create index ix_mp_refunds_order on public.marketplace_buyer_refunds (order_id);
create index ix_mp_refunds_open on public.marketplace_buyer_refunds (due_at) where closed_at is null;
alter table public.marketplace_buyer_refunds enable row level security;
revoke all on public.marketplace_buyer_refunds from public, anon, authenticated, service_role;

create function app.marketplace_refund_aladdin_part(p_refund public.marketplace_buyer_refunds)
returns numeric language sql immutable set search_path = '' as $$
  select p_refund.refund_egp - case when p_refund.seller_sends then p_refund.seller_cash_egp else 0 end;
$$;

-- What the buyer paid beforehand is used up first; the rest of a refund is cash the showroom collected.
create function app.marketplace_refund_seller_cash(p_order public.marketplace_orders, p_refund_id uuid, p_refund_egp numeric)
returns numeric language sql stable security definer set search_path = '' as $$
  select case when app.marketplace_order_carrier(p_order) = 'seller' and coalesce(p_order.balance_due_egp, 0) > 0
    then greatest(p_refund_egp - greatest(coalesce(p_order.paid_now_egp, 0)
      - coalesce((select sum(f.refund_egp - f.seller_cash_egp) from public.marketplace_buyer_refunds f
                   where f.order_id = p_order.id and f.id is distinct from p_refund_id), 0), 0), 0) else 0 end;
$$;

create function app.marketplace_refund_key(p_refund public.marketplace_buyer_refunds, p_post integer)
returns text language sql immutable set search_path = '' as $$
  select case when p_refund.return_id is null then 'refused:' || p_refund.order_id else 'return:' || p_refund.return_id end
      || case when p_post > 1 then ':' || p_post else '' end;
$$;

-- The goods are back at the showroom: posts the refund and puts it on the list of money to send.
create function app.marketplace_refund_open(p_order uuid, p_return uuid, p_reason text, p_actor uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o      public.marketplace_orders;
  f      public.marketplace_buyer_refunds;
  t      jsonb;
  q      jsonb;
  v_cash numeric;
begin
  select * into o from public.marketplace_orders where id = p_order for update;
  if exists (select 1 from public.marketplace_buyer_refunds x where x.order_id = o.id and x.return_id is not distinct from p_return) then
    return;
  end if;
  t := app.marketplace_order_terms(o);
  q := app.marketplace_refund_post(o.id, p_return, p_reason, false, null,
         case when p_return is null then 'refused:' || o.id else 'return:' || p_return end, p_actor, null);
  if (q ->> 'paid_egp')::numeric = 0 then -- a refused cash order: nothing was paid, nothing goes back
    perform app.marketplace_return_order_payment(o.id, 'not_collected');
    return;
  end if;
  v_cash := app.marketplace_refund_seller_cash(o, null, (q ->> 'refund_egp')::numeric);
  insert into public.marketplace_buyer_refunds (order_id, return_id, reason, refund_egp, seller_cash_egp, seller_sends, due_at)
  values (o.id, p_return, p_reason, (q ->> 'refund_egp')::numeric, v_cash, v_cash > 0 and t ->> 'cash_refund_by' = 'seller', now() + interval '7 days')
  returning * into f;
  perform app.marketplace_return_order_payment(o.id, 'refund_due');
  if app.marketplace_refund_aladdin_part(f) > 0 or f.refund_egp = 0 then
    perform app.marketplace_refund_tell_admins(f.id);
  end if;
  if v_cash > 0 then
    perform app.marketplace_notify_order_managers(o.id, 'marketplace.order.return_cash_due',
      jsonb_build_object('order_number', o.order_number, 'days', t ->> 'cash_refund_days'),
      jsonb_build_object('amount', app.marketplace_money(v_cash, true), 'receiver', case when f.seller_sends then 'الزبون' else 'علاء الدين' end),
      jsonb_build_object('amount', app.marketplace_money(v_cash, false), 'receiver', case when f.seller_sends then 'the buyer' else 'Aladdin' end));
  end if;
end;
$$;
comment on function app.marketplace_refund_open(uuid, uuid, text, uuid) is 'A refused order (return null) or a return is back at the showroom: posts its ledger entry and opens its refund. Safe to repeat.';

create function app.marketplace_refund_tell_admins(p_refund uuid)
returns void language sql security definer set search_path = '' as $$
  select app.marketplace_notify_admins('marketplace_payouts.manage', 'marketplace.order.return_refund_due', 'marketplace_order', o.id, '/admin/marketplace/refunds',
           jsonb_build_object('order_number', o.order_number, 'buyer_name', o.buyer_name,
             'due_date', to_char(f.due_at at time zone 'Africa/Cairo', 'YYYY-MM-DD'),
             'vars_ar', jsonb_build_object('amount', app.marketplace_money(app.marketplace_refund_aladdin_part(f), true)),
             'vars_en', jsonb_build_object('amount', app.marketplace_money(app.marketplace_refund_aladdin_part(f), false))))
    from public.marketplace_buyer_refunds f join public.marketplace_orders o on o.id = f.order_id where f.id = p_refund;
$$;

-- One part of the refund reached the buyer. The last part closes the refund, its return and the order's payment.
create function app.marketplace_refund_part_sent(p_refund uuid, p_by_seller boolean, p_reference text, p_actor uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  f        public.marketplace_buyer_refunds;
  o        public.marketplace_orders;
  r        public.marketplace_return_requests;
  v_amount numeric;
  v_role   text := case when p_by_seller then 'seller' else 'admin' end;
  v_pay    text;
begin
  select * into f from public.marketplace_buyer_refunds where id = p_refund;
  select * into o from public.marketplace_orders where id = f.order_id;
  v_amount := case when p_by_seller then f.seller_cash_egp else app.marketplace_refund_aladdin_part(f) end;
  perform app.marketplace_refund_sent(o.id, 'refund:' || coalesce(f.return_id, o.id) || case when p_by_seller then ':seller' else '' end,
    v_amount, p_by_seller, p_actor, p_reference);
  if p_by_seller then
    update public.marketplace_buyer_refunds set seller_sent_at = now(), seller_sent_by = p_actor, seller_reference = p_reference where id = f.id returning * into f;
  else
    update public.marketplace_buyer_refunds set sent_at = now(), sent_by = p_actor, reference = p_reference where id = f.id returning * into f;
  end if;
  if f.return_id is not null and v_amount > 0 then
    perform app.marketplace_return_event(f.return_id, 'refund_sent', 'received', 'received', v_role, p_reference);
  end if;
  if v_amount > 0 then
    perform app.notify_from_template(o.buyer_user_id, null, 'marketplace.order.return_refund_paid',
      case when f.return_id is null then 'marketplace_order' else 'marketplace_return' end, coalesce(f.return_id, o.id),
      case when f.return_id is null then '/market/orders/' || o.id else '/market/returns/' || f.return_id end,
      jsonb_build_object('order_number', o.order_number, 'reference', p_reference),
      jsonb_build_object('amount', app.marketplace_money(v_amount, true)), jsonb_build_object('amount', app.marketplace_money(v_amount, false)));
  end if;
  if (f.seller_sends and f.seller_sent_at is null) or (f.sent_at is null and (app.marketplace_refund_aladdin_part(f) > 0 or f.refund_egp = 0)) then
    return;
  end if;
  update public.marketplace_buyer_refunds set closed_at = now() where id = f.id;
  v_pay := 'refunded';
  if f.return_id is not null then
    select * into r from public.marketplace_return_requests where id = f.return_id;
    update public.marketplace_return_requests set status = 'refunded', closed_at = now(), in_admin_queue = false where id = r.id;
    perform app.marketplace_timer_close('return', r.id, 'return_refund_due', 'refund_sent');
    perform app.marketplace_return_event(r.id, 'refunded', r.status, 'refunded', v_role, null);
    -- the buyer keeps a part of the order: it stays paid
    if exists (select 1 from public.marketplace_order_items i where i.order_id = o.id and i.quantity_returned < i.quantity) then
      v_pay := 'collected';
    end if;
  end if;
  perform app.marketplace_return_order_payment(o.id, v_pay);
  if f.return_id is null then
    insert into public.marketplace_order_events (order_id, action, from_status, to_status, from_payment, to_payment, actor_user_id, actor_role, note)
    values (o.id, 'aladdin_refund_sent', o.status, o.status, o.payment_status, v_pay, p_actor, v_role, p_reference);
  else
    perform app.marketplace_order_event(o.id, 'return_closed', o.status, o.status, o.payment_status, v_pay, v_role, r.request_number);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. The hooks of the delivery stage
-- ---------------------------------------------------------------------------
create or replace function app.marketplace_order_refused(p_order uuid, p_actor uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.marketplace_orders;
begin
  select * into o from public.marketplace_orders where id = p_order for update;
  if not found or o.payment_terms_version is null or o.status <> 'returned' then
    raise exception 'mp:invalid_transition' using errcode = '23514';
  end if;
  perform app.marketplace_refund_open(o.id, null, 'refused', p_actor);
end;
$$;

create or replace function app.marketplace_return_courier_step(p_return uuid, p_step text, p_actor uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.marketplace_return_requests;
begin
  select * into r from public.marketplace_return_requests where id = p_return for update;
  if not found or r.money_reason is null or p_step is null or p_step not in ('picked_up', 'done') then
    raise exception 'mp:invalid_payload' using errcode = '22023';
  end if;
  if p_step = 'picked_up' and r.status = 'approved' then
    update public.marketplace_return_requests set status = 'in_transit', shipped_at = now() where id = r.id;
    perform app.marketplace_return_event(r.id, 'collected', r.status, 'in_transit', 'system', null);
    perform app.marketplace_notify_order_managers(r.order_id, 'marketplace.order.return_collected',
      jsonb_build_object('order_number', (select o.order_number from public.marketplace_orders o where o.id = r.order_id), 'request_number', r.request_number),
      jsonb_build_object('request_kind', case r.remedy when 'exchange' then 'استبدال' else 'إرجاع' end),
      jsonb_build_object('request_kind', case r.remedy when 'exchange' then 'exchange' else 'return' end));
  elsif p_step = 'done' and r.status in ('approved', 'in_transit') then
    -- the showroom still checks the goods and confirms them itself: that is what starts the refund
    perform app.marketplace_return_event(r.id, 'at_showroom', r.status, r.status, 'system', null);
  end if;
end;
$$;

create or replace function app.marketplace_buyer_cash_stopped(p_buyer uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select s.n > 0 and s.n <= (select count(*) from public.marketplace_orders o
                              where o.buyer_user_id = p_buyer and o.payment_method = 'cod' and o.status = 'returned' and o.payment_terms_version is not null)
    from (select (v.settings ->> 'refused_cash_limit')::integer as n from app.marketplace_payment_settings_current() v) s;
$$;

-- ---------------------------------------------------------------------------
-- 4. The return document and its steps
-- ---------------------------------------------------------------------------
create function app.marketplace_return_money_json(p_return uuid, p_for text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r      public.marketplace_return_requests;
  o      public.marketplace_orders;
  f      public.marketplace_buyer_refunds;
  t      jsonb;
  q      jsonb;
  v_back numeric;
  v_out  jsonb;
begin
  select * into r from public.marketplace_return_requests where id = p_return;
  if not found or r.money_reason is null then
    return null;
  end if;
  select * into o from public.marketplace_orders where id = r.order_id;
  select * into f from public.marketplace_buyer_refunds where return_id = r.id;
  t := app.marketplace_order_terms(o);
  q := app.marketplace_refund_quote(o.id, r.id, r.money_reason, coalesce(f.full_refund, false), f.bearer);
  v_back := least((q ->> 'return_shipping_egp')::numeric, (q ->> 'deducted_egp')::numeric);
  v_out := jsonb_build_object('reason', r.money_reason, 'carrier', q -> 'carrier');
  if r.remedy = 'refund' then
    v_out := v_out || jsonb_build_object('paid_egp', q -> 'paid_egp', 'deducted_egp', q -> 'deducted_egp',
      'delivery_egp', (q ->> 'deducted_egp')::numeric - v_back, 'return_shipping_egp', v_back, 'refund_egp', q -> 'refund_egp',
      'due_at', f.due_at, 'closed_at', f.closed_at,
      'sent', coalesce((select jsonb_agg(jsonb_build_object('amount_egp', x.amount, 'reference', x.ref, 'at', x.at) order by x.at)
        from (values (app.marketplace_refund_aladdin_part(f), f.reference, f.sent_at), (f.seller_cash_egp, f.seller_reference, f.seller_sent_at)) x(amount, ref, at)
       where x.at is not null and x.amount > 0), '[]'::jsonb));
    if p_for in ('seller', 'admin') then
      v_out := v_out || jsonb_build_object('seller_cash_egp', coalesce(f.seller_cash_egp, 0), 'seller_sends', coalesce(f.seller_sends, false),
        'seller_cash_due_at', f.created_at + make_interval(days => (t ->> 'cash_refund_days')::integer), 'seller_sent_at', f.seller_sent_at,
        'instapay', case when f.seller_cash_egp > 0 and not f.seller_sends then (select jsonb_build_object('address', v.settings -> 'instapay_address', 'account_name', v.settings -> 'instapay_account_name')
          from app.marketplace_payment_settings_current() v) end); -- Aladdin's account today: a cash order never had one
    end if;
  end if;
  if p_for in ('seller', 'admin') then -- the shipping the buyer did not pay, when the showroom carries it
    v_out := v_out || jsonb_build_object('seller_shipping_egp', case when q ->> 'bearer' <> 'seller' then 0
      when r.remedy = 'exchange' then (q ->> 'return_shipping_egp')::numeric else (q ->> 'borne_egp')::numeric end);
  end if;
  return v_out;
end;
$$;
comment on function app.marketplace_return_money_json(uuid, text) is 'The "money" part of a return of an order paid to Aladdin. The buyer never sees who carries the shipping or what the showroom holds.';

select pg_temp.patch_central_refunds('app.marketplace_return_doc(uuid, text)', E'    ''return_shipping_payer'', r.return_shipping_payer,',
  E'    ''money'', app.marketplace_return_money_json(r.id, p_for),\n    ''return_shipping_payer'', r.return_shipping_payer,');

-- every notification and the page say the amount the buyer really gets
create or replace function app.marketplace_return_refund_cap(p_return uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select case when r.money_reason is not null
      then coalesce((select f.refund_egp from public.marketplace_buyer_refunds f where f.return_id = r.id),
                    (app.marketplace_refund_quote(r.order_id, r.id, r.money_reason) ->> 'refund_egp')::numeric)
      else least(app.marketplace_return_value(r.id), coalesce(r.partial_refund_egp, app.marketplace_return_value(r.id))) end
    from public.marketplace_return_requests r where r.id = p_return;
$$;

create function app.marketplace_refund_waits_for_seller(p_return uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.marketplace_buyer_refunds f where f.return_id = p_return and f.seller_sends and f.seller_sent_at is null);
$$;

select pg_temp.patch_central_refunds('app.marketplace_return_actions(uuid, text)', E'    if r.status = ''approved'' then v_out := array_append(v_out, ''mark_shipped''); end if;',
  E'    if r.status = ''approved'' and r.money_reason is null then v_out := array_append(v_out, ''mark_shipped''); end if;');
select pg_temp.patch_central_refunds('app.marketplace_return_actions(uuid, text)', E'      if r.remedy = ''refund'' then v_out := array_append(v_out, ''propose_partial''); end if;',
  E'      if r.remedy = ''refund'' and r.money_reason is null then v_out := array_append(v_out, ''propose_partial''); end if;');
select pg_temp.patch_central_refunds('app.marketplace_return_actions(uuid, text)', E'    elsif r.status = ''received'' and r.remedy = ''refund'' and v_refund.id is null then',
  E'    elsif app.marketplace_refund_waits_for_seller(r.id) then v_out := array_append(v_out, ''send_cash_refund'');\n'
  || E'    elsif r.status = ''received'' and r.remedy = ''refund'' and v_refund.id is null and r.money_reason is null then');
select pg_temp.patch_central_refunds('app.marketplace_return_actions(uuid, text)', E'and r.escalated_reason is distinct from ''refund_unconfirmed'' then',
  E'and r.escalated_reason is distinct from ''refund_unconfirmed''\n'
  || E'       and not (r.money_reason is not null and r.remedy = ''refund'' and r.status = ''received'' and not app.marketplace_refund_waits_for_seller(r.id)) then');

select pg_temp.patch_central_refunds('app.marketplace_return_summary(uuid, text)', E'or (r.status = ''received'')\n',
  E'or (r.status = ''received'' and (r.money_reason is null or r.remedy = ''exchange'' or app.marketplace_refund_waits_for_seller(r.id)))\n');
select pg_temp.patch_central_refunds('app.marketplace_return_summary(uuid, text)', E'when ''buyer'' then r.status = ''approved'' or',
  E'when ''buyer'' then (r.status = ''approved'' and r.money_reason is null) or');

select pg_temp.patch_central_refunds('app.marketplace_return_decide(uuid, text, text, uuid, text, text, numeric, text)', E'    if r.remedy <> ''refund'' or p_partial is null',
  E'    if r.money_reason is not null or r.remedy <> ''refund'' or p_partial is null');
select pg_temp.patch_central_refunds('public.marketplace_seller_refund_record(uuid, numeric, text)', E'  if r.status <> ''received'' or r.remedy <> ''refund'' then',
  E'  if r.status <> ''received'' or r.remedy <> ''refund'' or r.money_reason is not null then');
select pg_temp.patch_central_refunds('public.marketplace_buyer_return_mark_shipped(uuid, text)', E'  if r.status <> ''approved'' then',
  E'  if r.status <> ''approved'' or r.money_reason is not null then');

-- the showroom confirmed the goods: the money of the return is posted
create function app.marketplace_return_money_due(p_return uuid, p_actor uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r      public.marketplace_return_requests;
  o      public.marketplace_orders;
  q      jsonb;
  v_back numeric;
  v_own  boolean;
begin
  select * into r from public.marketplace_return_requests where id = p_return;
  if r.remedy = 'refund' then
    perform app.marketplace_refund_open(r.order_id, r.id, r.money_reason, p_actor);
    perform app.marketplace_timer_open('return', r.id, 'return_refund_due', now());
    return;
  end if;
  -- an exchange gives no money back. Only the trip back is paid for, by whoever carries the shipping of this reason.
  select * into o from public.marketplace_orders where id = r.order_id;
  q := app.marketplace_refund_quote(o.id, r.id, r.money_reason);
  v_back := (q ->> 'return_shipping_egp')::numeric;
  v_own := q ->> 'carrier' = 'seller';
  if v_back > 0 and not (v_own and q ->> 'bearer' = 'seller') then
    perform app.marketplace_money_post('exchange_shipping', o.id, 'exchange:' || r.id, jsonb_build_array(
      case when q ->> 'bearer' = 'seller' then jsonb_build_object('account', 'seller_payable', 'seller', o.seller_organization_id, 'amount', v_back)
           else jsonb_build_object('account', 'shipping_cost', 'amount', v_back) end,
      case when v_own then jsonb_build_object('account', 'seller_payable', 'seller', o.seller_organization_id, 'amount', -v_back)
           else jsonb_build_object('account', 'delivery_income', 'amount', -v_back) end), p_actor, null);
  end if;
end;
$$;
select pg_temp.patch_central_refunds('public.marketplace_seller_return_receive(uuid, jsonb)', E'  if r.remedy = ''refund'' then\n    perform app.marketplace_timer_open(',
  E'  if r.money_reason is not null then\n    perform app.marketplace_return_money_due(r.id, (select auth.uid()));\n'
  || E'  elsif r.remedy = ''refund'' then\n    perform app.marketplace_timer_open(');

-- the 7 days are Aladdin's: the showroom is reminded only of cash it sends itself, and is never "silent" here
select pg_temp.patch_central_refunds('app.marketplace_return_timer_tick(public.marketplace_timers, timestamptz)',
  E'  if p_timer.kind = ''return_refund_due'' then\n    perform app.marketplace_return_notify(',
  E'  if p_timer.kind = ''return_refund_due'' and r.money_reason is not null then\n'
  || E'    if app.marketplace_refund_waits_for_seller(r.id) then\n'
  || E'      perform app.marketplace_return_notify(r.id, ''seller_reminder'', ''sellers'', null, null, v_hours);\n'
  || E'    end if;\n'
  || E'    perform app.marketplace_refund_tell_admins(f.id) from public.marketplace_buyer_refunds f\n'
  || E'      where f.return_id = r.id and f.sent_at is null and (app.marketplace_refund_aladdin_part(f) > 0 or f.refund_egp = 0);\n'
  || E'    update public.marketplace_timers set reminders_sent = reminders_sent + 1,\n'
  || E'           state = case when v_expired then ''expired'' else state end, closed_at = case when v_expired then p_now end,\n'
  || E'           closed_by_action = case when v_expired then ''expire'' end,\n'
  || E'           next_remind_at = case when v_expired then null else app.marketplace_timer_next_remind(p_timer, p_now) end\n'
  || E'     where id = p_timer.id and state = ''active'';\n'
  || E'    return ''reminded'';\n'
  || E'  end if;\n'
  || E'  if p_timer.kind = ''return_refund_due'' then\n    perform app.marketplace_return_notify(');

-- ---------------------------------------------------------------------------
-- 5. The buyer asks
-- ---------------------------------------------------------------------------
select pg_temp.patch_central_refunds('public.marketplace_buyer_return_create(uuid, text, jsonb, uuid, text, uuid[], text, text)',
  E'  v_payer text;\n', E'  v_payer text;\n  v_money text;\n');
select pg_temp.patch_central_refunds('public.marketplace_buyer_return_create(uuid, text, jsonb, uuid, text, uuid[], text, text)',
  E'  v_payer := coalesce(v_rule.shipping_payer, ''buyer'');\n',
  E'  v_payer := coalesce(v_rule.shipping_payer, ''buyer'');\n'
  || E'  if app.marketplace_return_reason_is_late(v_preset.id) and not app.marketplace_order_was_late(o) then\n'
  || E'    raise exception ''mp:preset_invalid'' using errcode = ''22023'';\n'
  || E'  end if;\n'
  || E'  if o.payment_terms_version is not null then\n'
  || E'    v_money := app.marketplace_return_money_reason(v_preset.id, v_claim, coalesce(v_rule.transit_damage, false));\n'
  || E'    if v_money = ''late'' then v_payer := ''seller''; end if;\n'
  || E'    if p_kind = ''exchange'' and v_money not in (''defect'', ''damage'') then\n'
  || E'      raise exception ''mp:return_not_eligible'' using errcode = ''23514'';\n'
  || E'    end if;\n'
  || E'  end if;\n');
select pg_temp.patch_central_refunds('public.marketplace_buyer_return_create(uuid, text, jsonb, uuid, text, uuid[], text, text)',
  E'return_shipping_payer, idempotency_key, seller_due_at)', E'return_shipping_payer, idempotency_key, seller_due_at, money_reason)');
select pg_temp.patch_central_refunds('public.marketplace_buyer_return_create(uuid, text, jsonb, uuid, text, uuid[], text, text)',
  E'now() + interval ''72 hours'')', E'now() + interval ''72 hours'', v_money)');

select pg_temp.patch_central_refunds('public.marketplace_buyer_return_eligibility(uuid)', E'''shipping_payer'', coalesce(ru.shipping_payer, ''buyer''))\n',
  E'''shipping_payer'', coalesce(ru.shipping_payer, ''buyer''))\n'
  || E'        || case when o.payment_terms_version is null then ''{}''::jsonb else jsonb_build_object(''money_reason'',\n'
  || E'             app.marketplace_return_money_reason(p.id, coalesce(ru.claim_type, ''general''), coalesce(ru.transit_damage, false))) end\n');
select pg_temp.patch_central_refunds('public.marketplace_buyer_return_eligibility(uuid)', E'where p.action = ''return_reason'' and p.is_active)',
  E'where p.action = ''return_reason'' and p.is_active\n        and (not app.marketplace_return_reason_is_late(p.id) or app.marketplace_order_was_late(o)))');

create function public.marketplace_buyer_refund_quote(p_order_id uuid, p_lines jsonb, p_reason_preset_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o      public.marketplace_orders;
  v_money text;
  v_id   uuid := gen_random_uuid();
  q      jsonb;
  v_back numeric;
begin
  select * into o from public.marketplace_orders where id = p_order_id and buyer_user_id = (select auth.uid()) and payment_terms_version is not null;
  if not found then
    raise exception 'mp:not_found' using errcode = '42501';
  end if;
  if o.status <> 'delivered' then
    raise exception 'mp:return_not_eligible' using errcode = '23514';
  end if;
  select app.marketplace_return_money_reason(p.id, coalesce(ru.claim_type, 'general'), coalesce(ru.transit_damage, false)) into v_money
    from public.marketplace_seller_message_presets p left join public.marketplace_return_reason_rules ru on ru.preset_id = p.id
   where p.id = p_reason_preset_id and p.action = 'return_reason' and p.is_active;
  if v_money is null then
    raise exception 'mp:preset_invalid' using errcode = '22023';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 50
     or exists (select 1 from jsonb_array_elements(p_lines) l where jsonb_typeof(l) <> 'object' or coalesce(l ->> 'quantity', '') !~ '^[1-9][0-9]{0,3}$'
                 or coalesce(l ->> 'item_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
     or (select count(*) <> count(distinct lower(l ->> 'item_id')) from jsonb_array_elements(p_lines) l)
     or (select count(*) from jsonb_array_elements(p_lines) l join public.marketplace_order_items i on i.id = (l ->> 'item_id')::uuid
          where i.order_id = o.id and (l ->> 'quantity')::integer <= i.quantity - i.quantity_returned) <> jsonb_array_length(p_lines) then
    raise exception 'mp:quantity_exceeds_order' using errcode = '23514';
  end if;
  -- one calculation for the preview and the refund: the lines are written as a cancelled request, read by the quote, and undone
  begin
    insert into public.marketplace_return_requests (id, request_number, order_id, buyer_user_id, seller_organization_id, kind, claim_type, reason_label_ar, reason_label_en,
      remedy, return_shipping_payer, idempotency_key, seller_due_at, status)
    values (v_id, 'preview-' || v_id, o.id, o.buyer_user_id, o.seller_organization_id, 'return', 'general', '-', '-', 'refund', 'buyer', 'preview-' || v_id, now(), 'cancelled');
    insert into public.marketplace_return_items (return_id, order_item_id, quantity)
    select v_id, (l ->> 'item_id')::uuid, (l ->> 'quantity')::integer from jsonb_array_elements(p_lines) l;
    q := app.marketplace_refund_quote(o.id, v_id, v_money);
    raise exception 'preview done' using errcode = 'MP000';
  exception when sqlstate 'MP000' then
    null;
  end;
  v_back := least((q ->> 'return_shipping_egp')::numeric, (q ->> 'deducted_egp')::numeric);
  return jsonb_build_object('reason', v_money, 'paid_egp', q -> 'paid_egp', 'deducted_egp', q -> 'deducted_egp',
    'delivery_egp', (q ->> 'deducted_egp')::numeric - v_back, 'return_shipping_egp', v_back, 'refund_egp', q -> 'refund_egp');
end;
$$;
comment on function public.marketplace_buyer_refund_quote(uuid, jsonb, uuid) is 'What the buyer gets back for these units and this reason, before the request is sent. Saves nothing.';

-- ---------------------------------------------------------------------------
-- 6. Sending the money, and the exception
-- ---------------------------------------------------------------------------
create function app.marketplace_refund_lock(p_refund uuid)
returns public.marketplace_buyer_refunds language plpgsql security definer set search_path = '' as $$
declare
  f public.marketplace_buyer_refunds;
begin
  perform 1 from public.marketplace_orders o where o.id = (select x.order_id from public.marketplace_buyer_refunds x where x.id = p_refund) for update;
  select * into f from public.marketplace_buyer_refunds where id = p_refund for update;
  if not found then
    raise exception 'mp:not_found' using errcode = '42501';
  end if;
  return f;
end;
$$;

create function public.marketplace_seller_cash_refund_sent(p_return_id uuid, p_reference text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r     public.marketplace_return_requests;
  f     public.marketplace_buyer_refunds;
  v_ref text := nullif(btrim(p_reference), '');
begin
  select * into r from public.marketplace_return_requests where id = p_return_id;
  if not found or not app.marketplace_can_manage_orders(r.seller_organization_id) then
    raise exception 'mp:not_found' using errcode = '42501';
  end if;
  if char_length(coalesce(v_ref, '')) not between 3 and 200 then
    raise exception 'mp:reference_required' using errcode = '22023';
  end if;
  select x.* into f from public.marketplace_buyer_refunds x where x.return_id = r.id;
  if f.id is null or not f.seller_sends then
    raise exception 'mp:invalid_transition' using errcode = '23514';
  end if;
  f := app.marketplace_refund_lock(f.id);
  if f.seller_sent_at is null then
    perform app.marketplace_refund_part_sent(f.id, true, v_ref, (select auth.uid()));
  end if;
  return app.marketplace_return_doc(r.id, 'seller');
end;
$$;

create function public.admin_marketplace_refund_send(p_refund_id uuid, p_reference text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.marketplace_assert_admin_permission('marketplace_payouts.manage');
  v_ref text := nullif(btrim(p_reference), '');
  f     public.marketplace_buyer_refunds := app.marketplace_refund_lock(p_refund_id);
begin
  if f.sent_at is not null then
    return jsonb_build_object('refund_id', f.id, 'replayed', true);
  end if;
  if f.closed_at is not null or (app.marketplace_refund_aladdin_part(f) = 0 and f.refund_egp > 0) then
    raise exception 'mp:invalid_transition' using errcode = '23514'; -- the showroom sends all of it
  end if;
  if f.refund_egp > 0 and char_length(coalesce(v_ref, '')) not between 3 and 200 then
    raise exception 'mp:reference_required' using errcode = '22023';
  end if;
  perform app.marketplace_refund_part_sent(f.id, false, case when f.refund_egp > 0 then v_ref end, v_uid);
  return jsonb_build_object('refund_id', f.id, 'replayed', false);
end;
$$;
comment on function public.admin_marketplace_refund_send(uuid, text) is 'Aladdin transferred its part of the refund. The transfer number is required; a refund of zero is closed without one.';

create function public.admin_marketplace_refund_exception(p_refund_id uuid, p_full boolean, p_bearer text, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := app.marketplace_assert_admin_permission('marketplace_payouts.manage');
  v_reason text := nullif(btrim(p_reason), '');
  f        public.marketplace_buyer_refunds := app.marketplace_refund_lock(p_refund_id);
  o        public.marketplace_orders;
  q        jsonb;
  v_txn    uuid;
  v_key    text;
  v_cash   numeric;
begin
  if p_full is null or (p_bearer is not null and p_bearer not in ('seller', 'aladdin')) then
    raise exception 'mp:invalid_payload' using errcode = '22023';
  end if;
  if char_length(coalesce(v_reason, '')) not between 3 and 300 then
    raise exception 'mp:reason_required' using errcode = '22023';
  end if;
  if f.sent_at is not null or f.closed_at is not null then
    raise exception 'mp:refund_already_sent' using errcode = '23514';
  end if;
  if f.full_refund = p_full and f.bearer is not distinct from p_bearer then
    return jsonb_build_object('refund_id', f.id, 'replayed', true);
  end if;
  q := app.marketplace_refund_quote(f.order_id, f.return_id, f.reason, p_full, p_bearer);
  if (q ->> 'refund_egp')::numeric < f.refund_egp then
    raise exception 'mp:refund_not_lower' using errcode = '23514';
  end if;
  v_key := app.marketplace_refund_key(f, f.posts);
  select t.id into v_txn from public.marketplace_ledger_transactions t where t.idempotency_key = v_key;
  if found then
    perform app.marketplace_ledger_reverse(v_txn, v_key || ':reversed', v_uid, v_reason);
  end if;
  perform app.marketplace_refund_post(f.order_id, f.return_id, f.reason, p_full, p_bearer, app.marketplace_refund_key(f, f.posts + 1), v_uid, v_reason);
  select * into o from public.marketplace_orders where id = f.order_id;
  -- cash the showroom already sent stays as it was: Aladdin pays the difference
  v_cash := case when f.seller_sent_at is not null then f.seller_cash_egp else app.marketplace_refund_seller_cash(o, f.id, (q ->> 'refund_egp')::numeric) end;
  update public.marketplace_buyer_refunds
     set full_refund = p_full, bearer = p_bearer, exception_reason = v_reason, exception_by = v_uid, exception_at = now(), posts = f.posts + 1,
         refund_egp = (q ->> 'refund_egp')::numeric, seller_cash_egp = v_cash,
         seller_sends = v_cash > 0 and app.marketplace_order_terms(o) ->> 'cash_refund_by' = 'seller'
   where id = f.id;
  return jsonb_build_object('refund_id', f.id, 'replayed', false);
end;
$$;
comment on function public.admin_marketplace_refund_exception(uuid, boolean, text, text) is
  'One order, before the money is sent: refund everything and/or change who carries the shipping. Reverses the posted entry and posts it again; the ledger notes keep every reason.';

create function public.admin_marketplace_refunds(p_tab text default 'due', p_limit integer default 20, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if p_tab is null or p_tab not in ('due', 'done') then
    raise exception 'mp:invalid_payload' using errcode = '22023';
  end if;
  perform app.marketplace_assert_admin_permission('marketplace_payouts.manage');
  return (
    with every as (
      select f.id as refund_id, f.order_id, f.return_id, f.reason, case when f.closed_at is null then 'due' else 'done' end as tab, f.due_at, f.closed_at as done_at
        from public.marketplace_buyer_refunds f
      union all
      select null, o.id, null, 'cancelled', case o.payment_status when 'refund_due' then 'due' else 'done' end, o.cancelled_at + interval '7 days',
             case when o.payment_status = 'refunded' then (select max(e.created_at) from public.marketplace_order_events e where e.order_id = o.id and e.action = 'aladdin_refund_sent') end
        from public.marketplace_orders o
       where o.payment_terms_version is not null and o.status = 'cancelled' and o.payment_status in ('refund_due', 'refunded')),
    page as (
      select * from every e where e.tab = p_tab
       order by case when p_tab = 'due' then e.due_at end, e.done_at desc nulls last, e.order_id
       limit least(greatest(coalesce(p_limit, 20), 1), 100) offset greatest(coalesce(p_offset, 0), 0))
    select jsonb_build_object(
      'counts', jsonb_build_object('due', (select count(*) from every e where e.tab = 'due'), 'done', (select count(*) from every e where e.tab = 'done')),
      'total', (select count(*) from every e where e.tab = p_tab),
      'items', coalesce((select jsonb_agg(jsonb_build_object(
          'refund_id', p.refund_id, 'order_id', p.order_id, 'order_number', o.order_number, 'return_id', p.return_id, 'return_number', r.request_number,
          'reason', p.reason, 'reason_label_ar', r.reason_label_ar, 'reason_label_en', r.reason_label_en,
          'buyer_name', o.buyer_name, 'buyer_phone', o.buyer_phone, 'seller_name', (select org.name from public.organizations org where org.id = o.seller_organization_id),
          'payment_method', o.payment_method, 'due_at', p.due_at, 'done_at', p.done_at, 'confirmed', o.payment_confirmed_at is not null,
          'paid_egp', coalesce((now_q.q ->> 'paid_egp')::numeric, o.paid_now_egp), 'deducted_egp', coalesce((now_q.q ->> 'deducted_egp')::numeric, 0),
          'refund_egp', coalesce(f.refund_egp, o.paid_now_egp), 'send_egp', coalesce(app.marketplace_refund_aladdin_part(f), o.paid_now_egp),
          'seller_cash_egp', coalesce(f.seller_cash_egp, 0), 'seller_sends', coalesce(f.seller_sends, false), 'seller_sent_at', f.seller_sent_at,
          'seller_cash_due_at', case when f.seller_cash_egp > 0 then f.created_at + make_interval(days => (app.marketplace_order_terms(o) ->> 'cash_refund_days')::integer) end,
          'reference', coalesce(f.reference, case when p.refund_id is null then (select e.note from public.marketplace_order_events e
             where e.order_id = o.id and e.action = 'aladdin_refund_sent' order by e.sequence desc limit 1) end),
          'exception', case when f.id is not null then jsonb_build_object('open', f.sent_at is null and f.closed_at is null, 'full', f.full_refund, 'bearer', f.bearer, 'reason', f.exception_reason,
             'rule', jsonb_build_object('refund_egp', rule_q.q -> 'refund_egp', 'deducted_egp', rule_q.q -> 'deducted_egp', 'borne_egp', rule_q.q -> 'borne_egp', 'bearer', rule_q.q -> 'bearer'),
             'all', jsonb_build_object('refund_egp', full_q.q -> 'refund_egp', 'borne_egp', full_q.q -> 'borne_egp')) end,
          'receipt_key', (select pr.object_key from public.marketplace_payment_proofs pr where pr.order_id = o.id and pr.upload_state = 'confirmed' and pr.status <> 'superseded'
             order by pr.created_at desc, pr.id limit 1))
          order by case when p_tab = 'due' then p.due_at end, p.done_at desc nulls last, p.order_id)
        from page p join public.marketplace_orders o on o.id = p.order_id
        left join public.marketplace_buyer_refunds f on f.id = p.refund_id
        left join public.marketplace_return_requests r on r.id = p.return_id
        left join lateral (select case when f.id is not null then app.marketplace_refund_quote(f.order_id, f.return_id, f.reason, f.full_refund, f.bearer) end as q) now_q on true
        left join lateral (select case when f.id is not null then app.marketplace_refund_quote(f.order_id, f.return_id, f.reason) end as q) rule_q on true
        left join lateral (select case when f.id is not null then app.marketplace_refund_quote(f.order_id, f.return_id, f.reason, true) end as q) full_q on true), '[]'::jsonb)));
end;
$$;
comment on function public.admin_marketplace_refunds(text, integer, integer) is 'Money that goes back to buyers: cancelled, refused and returned orders in one list, the most urgent first.';

-- the receipts page counts the same list
select pg_temp.patch_central_refunds('public.admin_marketplace_receipts(text, integer, integer)', E'then count(*) filter (where x.tab = ''refunds'') end),',
  E'then count(*) filter (where x.tab = ''refunds'')\n          + (select count(*) from public.marketplace_buyer_refunds f where f.closed_at is null) end),');

-- ---------------------------------------------------------------------------
-- 7. Notification texts
-- ---------------------------------------------------------------------------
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
select pg_temp.extend_in_check('public.notifications'::regclass, 'ck_notifications_event_type_known', 'event_type',
  array['marketplace.order.return_refund_due', 'marketplace.order.return_refund_paid', 'marketplace.order.return_cash_due', 'marketplace.order.return_collected']);
insert into public.notification_templates
  (key, event_type, variables, default_title_ar, default_body_ar, default_title_en, default_body_en) values
  ('marketplace.order.return_refund_due', 'marketplace.order.return_refund_due', array['order_number', 'buyer_name', 'amount', 'due_date'],
   'مبلغ يرجع لزبون', 'عاد منتج الطلب {order_number} إلى المعرض، وللزبون {buyer_name} مبلغ {amount}. حوّله قبل {due_date}.',
   'Money to send back', 'The goods of order {order_number} are back at the showroom and {buyer_name} is owed {amount}. Send it before {due_date}.'),
  ('marketplace.order.return_refund_paid', 'marketplace.order.return_refund_paid', array['order_number', 'amount', 'reference'],
   'رددنا لك المبلغ', 'وصلك تحويل بقيمة {amount} عن الطلب {order_number}. رقم التحويل: {reference}',
   'Your money was sent back', 'A transfer of {amount} was sent to you for order {order_number}. Transfer reference: {reference}'),
  ('marketplace.order.return_cash_due', 'marketplace.order.return_cash_due', array['order_number', 'amount', 'receiver', 'days'],
   'كاش مرتجع معك', 'كاش الطلب {order_number} معك وقد عاد المنتج إليك. حوّل {amount} إلى {receiver} بإنستاباي خلال {days} أيام.',
   'You hold the cash of a return', 'You hold the cash of order {order_number}, and its goods are back with you. Send {amount} to {receiver} by InstaPay within {days} days.'),
  ('marketplace.order.return_collected', 'marketplace.order.return_collected', array['order_number', 'request_number', 'request_kind'],
   'المنتج في الطريق إليك', 'استلم مندوبنا منتج طلب ال{request_kind} {request_number} (الطلب {order_number}) من الزبون. أكّد استلامه عند وصوله.',
   'The items are on their way', 'Our courier collected the items of {request_kind} request {request_number} (order {order_number}). Mark them received when they arrive.')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 8. Access
-- ---------------------------------------------------------------------------
revoke all on function app.marketplace_return_reason_is_late(uuid), app.marketplace_return_money_reason(uuid, text, boolean),
  app.marketplace_order_was_late(public.marketplace_orders), app.marketplace_refund_aladdin_part(public.marketplace_buyer_refunds),
  app.marketplace_refund_seller_cash(public.marketplace_orders, uuid, numeric), app.marketplace_refund_key(public.marketplace_buyer_refunds, integer),
  app.marketplace_refund_open(uuid, uuid, text, uuid), app.marketplace_refund_tell_admins(uuid), app.marketplace_refund_part_sent(uuid, boolean, text, uuid),
  app.marketplace_return_money_json(uuid, text), app.marketplace_refund_waits_for_seller(uuid), app.marketplace_return_money_due(uuid, uuid),
  app.marketplace_refund_lock(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.marketplace_buyer_refund_quote(uuid, jsonb, uuid), public.marketplace_seller_cash_refund_sent(uuid, text),
  public.admin_marketplace_refund_send(uuid, text), public.admin_marketplace_refund_exception(uuid, boolean, text, text),
  public.admin_marketplace_refunds(text, integer, integer) from public, anon, service_role;
grant execute on function public.marketplace_buyer_refund_quote(uuid, jsonb, uuid), public.marketplace_seller_cash_refund_sent(uuid, text),
  public.admin_marketplace_refund_send(uuid, text), public.admin_marketplace_refund_exception(uuid, boolean, text, text),
  public.admin_marketplace_refunds(text, integer, integer) to authenticated;
