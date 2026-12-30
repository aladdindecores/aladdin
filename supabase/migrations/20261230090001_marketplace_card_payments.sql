-- Card payments through Kashier, the database part (ADR-0046; plan docs/superpowers/plans/2026-12-28-kashier-card-payments.md).
--
-- WHAT
--   1. marketplace_platform_settings.card_payment_enabled, OFF. Card is offered only when it AND central_payment_enabled are on.
--   2. Payment method 'card': paid in full to Aladdin, no receipt. The order waits in awaiting_payment; 30 minutes, then it is
--      cancelled and the stock freed (timer order_card_payment).
--   3. marketplace_payment_attempts (one Kashier session per try) and marketplace_payment_events (what the provider reported,
--      chosen fields only: never card data or tokens).
--   4. public.marketplace_card_payment_apply: the one way a provider result changes anything. A paid result confirms the order
--      through app.marketplace_payment_confirm; money for a cancelled order is marked to be sent back.
--
-- WHILE THE SWITCH IS OFF every answer is the one of today.
-- Existing functions are patched as text; a patch that does not find its text exactly once stops the migration.

create or replace function pg_temp.patch_card(p_fn regprocedure, p_old text, p_new text)
returns void language plpgsql as $f$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
begin
  if (length(v_def) - length(replace(v_def, p_old, ''))) <> length(p_old) then
    raise exception 'patch of %: expected one match of "%"', p_fn, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$f$;

create or replace function pg_temp.extend_card_check(p_table regclass, p_constraint text, p_column text, p_new text[])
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

-- ---------------------------------------------------------------------------
-- 1. Switch
-- ---------------------------------------------------------------------------
alter table public.marketplace_platform_settings add column card_payment_enabled boolean not null default false;
comment on column public.marketplace_platform_settings.card_payment_enabled is
  'Buyers may pay Aladdin by card (Kashier). Needs central_payment_enabled too. Off until the server holds the keys and a real payment was tried.';

create function app.marketplace_card_payment_on()
returns boolean language sql stable security definer set search_path = '' as $$
  select app.marketplace_central_payment_on()
     and coalesce((select s.card_payment_enabled from public.marketplace_platform_settings s limit 1), false);
$$;

-- ---------------------------------------------------------------------------
-- 2. Constraints
-- ---------------------------------------------------------------------------
select pg_temp.extend_card_check('public.marketplace_orders'::regclass, 'ck_mp_orders_payment_method', 'payment_method', array['card']);
select pg_temp.extend_card_check('public.marketplace_checkout_sessions'::regclass, 'ck_mp_sessions_payment', 'payment_method', array['card']);
select pg_temp.extend_card_check('public.marketplace_order_cancellations'::regclass, 'ck_mp_cancel_reason', 'reason_code', array['timeout_card_payment']);
select pg_temp.extend_card_check('public.marketplace_timers'::regclass, 'ck_mp_timers_kind', 'kind', array['order_card_payment']);

alter table public.marketplace_orders
  drop constraint ck_mp_orders_payment_status,
  drop constraint ck_mp_orders_deposit,
  add constraint ck_mp_orders_payment_status check (
    (payment_method = 'cod' and payment_status in ('pending', 'collected', 'not_collected', 'refund_due', 'refunded'))
    or (payment_method = 'card' and payment_status in ('awaiting_card', 'collected', 'not_collected', 'refund_due', 'refunded'))
    or (payment_method in ('instapay', 'instapay_full', 'instapay_deposit') and payment_status in
        ('awaiting_deposit', 'deposit_submitted', 'deposit_accepted', 'deposit_rejected',
         'receipt_submitted', 'receipt_accepted', 'receipt_disputed', 'collected', 'not_collected', 'refund_due', 'refunded'))),
  add constraint ck_mp_orders_deposit check (
    (payment_method in ('instapay', 'instapay_deposit') and deposit_percent is not null and deposit_egp is not null
       and instapay_address is not null and instapay_account_name is not null)
    or (payment_method = 'instapay_full' and deposit_percent is null and deposit_egp is null
       and instapay_address is not null and instapay_account_name is not null)
    or (payment_method in ('cod', 'card') and deposit_percent is null and deposit_egp is null)),
  add constraint ck_mp_orders_card check (payment_method <> 'card' or payment_terms_version is not null);

-- ---------------------------------------------------------------------------
-- 3. Notification texts
-- ---------------------------------------------------------------------------
select pg_temp.extend_card_check('public.notifications'::regclass, 'ck_notifications_event_type_known', 'event_type',
  array['marketplace.order.cancelled_timeout_card', 'marketplace.order.card_review']);
insert into public.notification_templates
  (key, event_type, variables, default_title_ar, default_body_ar, default_title_en, default_body_en) values
  ('marketplace.order.cancelled_timeout_card', 'marketplace.order.cancelled_timeout_card', array['order_number'],
   'أُلغي الطلب لعدم إتمام الدفع', 'أُلغي الطلب {order_number} لأن الدفع بالكارت لم يكتمل خلال 30 دقيقة. يمكنك الطلب من جديد.',
   'Order cancelled: payment not completed', 'Order {order_number} was cancelled because the card payment was not completed within 30 minutes. You can order again.'),
  ('marketplace.order.card_review', 'marketplace.order.card_review', array['order_number', 'buyer_name', 'amount'],
   'دفعة كارت تحتاج مراجعة', 'وصلت من Kashier دفعة لا تطابق الطلب {order_number} للزبون {buyer_name} (المطلوب {amount}). راجعها في لوحة Kashier.',
   'A card payment needs a look', 'Kashier reported a payment that does not fit order {order_number} of {buyer_name} (expected {amount}). Check it in the Kashier dashboard.')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 4. Checkout
-- ---------------------------------------------------------------------------
select pg_temp.patch_card('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  'p_payment_method not in (''cod'', ''instapay_full'', ''instapay_deposit'')', 'p_payment_method not in (''cod'', ''instapay_full'', ''instapay_deposit'', ''card'')');
select pg_temp.patch_card('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  'then jsonb_build_object(''deposit_percent'', s.instapay_deposit_percent) end);',
  E'then jsonb_build_object(''deposit_percent'', s.instapay_deposit_percent) end)\n'
  || E'    || case when app.marketplace_card_payment_on() then jsonb_build_object(''card'', true) else ''{}''::jsonb end;');
select pg_temp.patch_card('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  'or (p_payment_method = ''instapay_deposit'' and not coalesce(s.instapay_enabled, false)) then',
  E'or (p_payment_method = ''instapay_deposit'' and not coalesce(s.instapay_enabled, false))\n'
  || E'       or (p_payment_method = ''card'' and not app.marketplace_card_payment_on()) then');
select pg_temp.patch_card('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  'when ''cod'' then 0 when ''instapay_full'' then v_total', 'when ''cod'' then 0 when ''card'' then v_total when ''instapay_full'' then v_total');

-- card is the suggestion only when nothing else is offered
select pg_temp.patch_card('public.marketplace_checkout_prepare(jsonb, text, uuid, text, text, uuid)',
  'then ''instapay_deposit'' end;', 'then ''instapay_deposit'' when (v_methods ->> ''card'')::boolean then ''card'' end;');

select pg_temp.patch_card('public.marketplace_checkout_confirm(uuid, text, text, text)',
  'case v_method when ''cod'' then ''pending'' else', 'case v_method when ''cod'' then ''pending'' when ''card'' then ''awaiting_card'' else');
select pg_temp.patch_card('public.marketplace_checkout_confirm(uuid, text, text, text)',
  E'if v_method <> ''cod'' then\n    update public.marketplace_payment_proofs set order_id = o.id',
  E'if v_method not in (''cod'', ''card'') then\n    update public.marketplace_payment_proofs set order_id = o.id');
select pg_temp.patch_card('public.marketplace_checkout_confirm(uuid, text, text, text)',
  E'    perform app.marketplace_timer_open(''order'', o.id, ''order_seller_start'', o.placed_at);\n  end if;\n',
  E'    perform app.marketplace_timer_open(''order'', o.id, ''order_seller_start'', o.placed_at);\n'
  || E'  elsif v_method = ''card'' then\n'
  || E'    perform app.marketplace_timer_open(''order'', o.id, ''order_card_payment'', o.placed_at);\n  end if;\n');
-- an unpaid card order costs nothing to make and holds stock: a buyer has at most three at a time
select pg_temp.patch_card('public.marketplace_checkout_confirm(uuid, text, text, text)',
  E'  v_estimate := q -> ''delivery'' -> ''estimate'';\n',
  E'  v_estimate := q -> ''delivery'' -> ''estimate'';\n'
  || E'  if v_method = ''card'' and (select count(*) from public.marketplace_orders x\n'
  || E'       where x.buyer_user_id = v_uid and x.status = ''awaiting_payment'' and x.payment_method = ''card'') >= 3 then\n'
  || E'    raise exception ''mp:too_many_unpaid_orders'' using errcode = ''23514'';\n  end if;\n');

-- ---------------------------------------------------------------------------
-- 5. State machine, notifications, timer
-- ---------------------------------------------------------------------------
select pg_temp.patch_card('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)',
  '''cancel_timeout_seller'', ''cancel_timeout_receipt'' then', '''cancel_timeout_seller'', ''cancel_timeout_receipt'', ''cancel_timeout_card'' then');
select pg_temp.patch_card('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)',
  'or (p_action = ''cancel_timeout_seller'' and o.status = ''new'')',
  E'or (p_action = ''cancel_timeout_seller'' and o.status = ''new'')\n'
  || E'             or (p_action = ''cancel_timeout_card'' and o.status = ''awaiting_payment'' and o.payment_method = ''card'')');
select pg_temp.patch_card('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)',
  'when ''cancel_timeout_seller'' then ''cancelled_timeout_seller'' else',
  'when ''cancel_timeout_seller'' then ''cancelled_timeout_seller'' when ''cancel_timeout_card'' then ''cancelled_timeout_card'' else');
select pg_temp.patch_card('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)',
  'when ''cancel_timeout_seller'' then ''timeout_seller_start''', 'when ''cancel_timeout_card'' then ''timeout_card_payment'' when ''cancel_timeout_seller'' then ''timeout_seller_start''');
select pg_temp.patch_card('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)',
  'when ''cancel_timeout_seller'' then ''No preparation started in time''',
  'when ''cancel_timeout_card'' then ''Card payment not completed in time'' when ''cancel_timeout_seller'' then ''No preparation started in time''');
select pg_temp.patch_card('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)',
  E'    perform app.marketplace_timer_close(''order'', o.id, ''order_receipt_resubmit'', ''cancel'');\n',
  E'    perform app.marketplace_timer_close(''order'', o.id, ''order_receipt_resubmit'', ''cancel'');\n'
  || E'    perform app.marketplace_timer_close(''order'', o.id, ''order_card_payment'', ''cancel'');\n');
select pg_temp.patch_card('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)',
  E'''order_receipt_resubmit'', p_action); end if;\n',
  E'''order_receipt_resubmit'', p_action); end if;\n'
  || E'  if p_action = ''confirm_payment'' then perform app.marketplace_timer_close(''order'', o.id, ''order_card_payment'', p_action); end if;\n');

-- a card order that is not paid yet asks nothing of anyone: there is no receipt to review
select pg_temp.patch_card('app.marketplace_order_notify(uuid, text, jsonb)',
  'if p_event = ''refund_due'' or (',
  E'if p_event = ''placed'' and o.payment_method = ''card'' and app.marketplace_order_hidden_from_seller(o) then\n    return;\n  end if;\n'
  || E'  if p_event = ''refund_due'' or (');

select pg_temp.patch_card('app.marketplace_timer_open(text, uuid, text, timestamptz)',
  'when ''order_seller_start'' then interval ''72 hours''', 'when ''order_card_payment'' then interval ''30 minutes'' when ''order_seller_start'' then interval ''72 hours''');
select pg_temp.patch_card('app.marketplace_timer_handle(public.marketplace_timers, timestamptz)',
  E'  elsif p_timer.kind = ''order_receipt_resubmit'' then\n    v_active',
  E'  elsif p_timer.kind = ''order_card_payment'' then\n'
  || E'    v_active := o.source = ''v2'' and o.status = ''awaiting_payment'' and o.payment_method = ''card'';\n'
  || E'    v_action := ''cancel_timeout_card'';\n'
  || E'  elsif p_timer.kind = ''order_receipt_resubmit'' then\n    v_active');

-- ---------------------------------------------------------------------------
-- 6. Admin: an unpaid card order is nobody's work; money that arrived by card cannot be "not found"
-- ---------------------------------------------------------------------------
select pg_temp.patch_card('public.admin_marketplace_receipts(text, integer, integer)',
  '(o.status = ''awaiting_payment'' or ', '((o.status = ''awaiting_payment'' and o.payment_method <> ''card'') or ');
select pg_temp.patch_card('public.admin_marketplace_order_refund(uuid, boolean, text)',
  '(not p_sent and o.payment_confirmed_at is not null)', '(not p_sent and (o.payment_confirmed_at is not null or o.payment_method = ''card''))');

-- ---------------------------------------------------------------------------
-- 7. Attempts and events
-- ---------------------------------------------------------------------------
create table public.marketplace_payment_attempts (
  id          uuid          primary key default gen_random_uuid(),
  order_id    uuid          not null references public.marketplace_orders (id) on delete restrict,
  amount_egp  numeric(14,2) not null,
  state       text          not null default 'created',
  session_id  text,
  session_url text,
  expires_at  timestamptz   not null,
  created_at  timestamptz   not null default now(),
  updated_at  timestamptz   not null default now(),
  constraint ck_mp_attempts_state check (state in ('created', 'open', 'paid', 'closed', 'review')),
  constraint ck_mp_attempts_amount check (amount_egp > 0),
  constraint ck_mp_attempts_session check ((session_id is null) = (session_url is null)
    and char_length(coalesce(session_id, 'x')) <= 200 and char_length(coalesce(session_url, 'x')) <= 1000)
);
comment on table public.marketplace_payment_attempts is
  'One try to pay a card order. Its id is the order reference given to Kashier. At most one unfinished attempt per order. No client grant.';
create unique index ux_mp_attempts_unfinished on public.marketplace_payment_attempts (order_id) where state in ('created', 'open');
create unique index ux_mp_attempts_session on public.marketplace_payment_attempts (session_id) where session_id is not null;
create index ix_mp_attempts_order on public.marketplace_payment_attempts (order_id, created_at desc);
create trigger set_mp_attempts_updated_at before update on public.marketplace_payment_attempts
  for each row execute function app.set_updated_at();

create table public.marketplace_payment_events (
  id             uuid          primary key default gen_random_uuid(),
  attempt_id     uuid          not null references public.marketplace_payment_attempts (id) on delete restrict,
  transaction_id text          not null,
  status         text          not null,
  amount_egp     numeric(14,2),
  currency       text,
  source         text          not null,
  outcome        text          not null,
  created_at     timestamptz   not null default now(),
  constraint uq_mp_payment_events unique (transaction_id, status),
  constraint ck_mp_events_status check (status in ('paid', 'failed')),
  constraint ck_mp_events_source check (source in ('webhook', 'return', 'job')),
  constraint ck_mp_events_transaction check (char_length(transaction_id) between 1 and 200),
  constraint ck_mp_events_currency check (currency is null or char_length(currency) <= 10)
);
comment on table public.marketplace_payment_events is
  'What the payment provider reported, once per transaction and status. Chosen fields only: never card data, tokens or account details. Written by public.marketplace_card_payment_apply; no client grant.';
create index ix_mp_payment_events_attempt on public.marketplace_payment_events (attempt_id, created_at);

alter table public.marketplace_payment_attempts enable row level security;
alter table public.marketplace_payment_events enable row level security;
revoke all on public.marketplace_payment_attempts, public.marketplace_payment_events from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 8. Functions
-- ---------------------------------------------------------------------------
-- The buyer asks to pay. Returns the unfinished attempt, or a new one. The amount comes from the order, never from the caller.
create function public.marketplace_card_attempt_start(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  o     public.marketplace_orders;
  t     public.marketplace_payment_attempts;
  v_exp timestamptz;
begin
  if v_uid is null then
    raise exception 'mp:auth_required' using errcode = '42501';
  end if;
  select * into o from public.marketplace_orders where id = p_order_id and buyer_user_id = v_uid for update;
  if not found then
    raise exception 'mp:not_found' using errcode = '42501';
  end if;
  if o.payment_method <> 'card' or o.status <> 'awaiting_payment' then
    raise exception 'mp:invalid_transition' using errcode = '23514';
  end if;
  -- the provider's page closes 5 minutes before the order is cancelled
  v_exp := o.placed_at + interval '25 minutes';
  if v_exp < now() + interval '2 minutes' then
    raise exception 'mp:payment_window_closed' using errcode = '23514';
  end if;
  -- the provider already reported money for this order that did not fit it: a person looks first, or the buyer pays twice
  if exists (select 1 from public.marketplace_payment_attempts where order_id = o.id and state = 'review') then
    raise exception 'mp:payment_under_review' using errcode = '23514';
  end if;
  select * into t from public.marketplace_payment_attempts where order_id = o.id and state in ('created', 'open');
  if not found then
    insert into public.marketplace_payment_attempts (order_id, amount_egp, expires_at) values (o.id, o.paid_now_egp, v_exp) returning * into t;
  end if;
  return jsonb_build_object('attempt_id', t.id, 'order_number', o.order_number, 'amount_egp', t.amount_egp,
    'session_url', t.session_url, 'expires_at', t.expires_at);
end;
$$;

-- The server created the provider's session.
create function public.marketplace_card_attempt_session(p_attempt_id uuid, p_session_id text, p_session_url text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(p_session_id, '') = '' or coalesce(p_session_url, '') !~ '^https://' then
    raise exception 'mp:invalid_payload' using errcode = '22023';
  end if;
  update public.marketplace_payment_attempts set session_id = p_session_id, session_url = p_session_url, state = 'open'
   where id = p_attempt_id and state = 'created';
  if not found and not exists (select 1 from public.marketplace_payment_attempts where id = p_attempt_id and session_id = p_session_id) then
    raise exception 'mp:not_found' using errcode = '42501';
  end if;
end;
$$;

-- What the server needs to ask the provider about an attempt.
create function public.marketplace_card_attempt_get(p_attempt_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('attempt_id', t.id, 'order_id', t.order_id, 'state', t.state, 'amount_egp', t.amount_egp,
           'session_id', t.session_id, 'expires_at', t.expires_at)
    from public.marketplace_payment_attempts t where t.id = p_attempt_id;
$$;

-- What the periodic job asks the provider about. Cancelled orders stay in: that is where money paid too late is found.
create function public.marketplace_card_attempts_due(p_limit integer default 50)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('attempt_id', t.id, 'order_id', t.order_id, 'session_id', t.session_id,
           'amount_egp', t.amount_egp, 'expires_at', t.expires_at) order by t.updated_at, t.id), '[]'::jsonb)
    from (select * from public.marketplace_payment_attempts
           where state in ('created', 'open') and session_id is not null
           order by updated_at, id limit least(greatest(coalesce(p_limit, 50), 1), 200)) t;
$$;

-- The provider's session is over without a payment: the buyer may start another.
create function public.marketplace_card_attempt_close(p_attempt_id uuid)
returns void language sql security definer set search_path = '' as $$
  update public.marketplace_payment_attempts set state = 'closed' where id = p_attempt_id and state in ('created', 'open');
$$;

-- One result from the provider. p_transaction_id must come from the same place every time (the server's status lookup), or one
-- payment would look like two. The caller sends what the provider answered; this function decides what it means.
create function public.marketplace_card_payment_apply(p_attempt_id uuid, p_transaction_id text, p_status text,
                                                      p_amount_egp numeric, p_currency text, p_source text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  t         public.marketplace_payment_attempts;
  o         public.marketplace_orders;
  v_outcome text;
  v_event   uuid;
begin
  select * into t from public.marketplace_payment_attempts where id = p_attempt_id;
  if not found then
    raise exception 'mp:not_found' using errcode = '42501';
  end if;
  -- the order first, like every other path that changes it
  select * into o from public.marketplace_orders where id = t.order_id for update;
  insert into public.marketplace_payment_events (attempt_id, transaction_id, status, amount_egp, currency, source, outcome)
  values (t.id, p_transaction_id, p_status, p_amount_egp, p_currency, p_source, 'received')
  on conflict (transaction_id, status) do nothing
  returning id into v_event;
  if v_event is null then
    return jsonb_build_object('order_id', o.id, 'outcome', 'duplicate');
  end if;

  if p_status = 'failed' then
    v_outcome := 'failed';
  elsif p_currency is distinct from 'EGP' or p_amount_egp is distinct from t.amount_egp or t.amount_egp <> o.paid_now_egp then
    v_outcome := 'mismatch';
  elsif o.payment_confirmed_at is not null or o.payment_status in ('collected', 'refund_due', 'refunded') then
    v_outcome := 'second_payment';
  elsif o.status = 'awaiting_payment' then
    perform app.marketplace_payment_confirm(o.id, p_amount_egp, 'kashier', p_transaction_id, null);
    v_outcome := 'confirmed';
  elsif o.status = 'cancelled' and o.payment_status = 'not_collected' then
    -- paid after the order was cancelled: the money is Aladdin's debt to the buyer
    perform app.marketplace_payment_ledger_in(o, null, 'kashier after cancel:' || p_transaction_id);
    perform set_config('app.marketplace_order_apply', 'on', true);
    update public.marketplace_orders set payment_status = 'refund_due' where id = o.id;
    perform set_config('app.marketplace_order_apply', 'off', true);
    insert into public.marketplace_order_events (order_id, action, from_status, to_status, from_payment, to_payment, actor_role)
    values (o.id, 'card_paid_after_cancel', o.status, o.status, o.payment_status, 'refund_due', 'system');
    perform app.marketplace_order_notify(o.id, 'refund_due');
    v_outcome := 'paid_after_cancel';
  else
    v_outcome := 'mismatch';
  end if;

  update public.marketplace_payment_events set outcome = v_outcome where id = v_event;
  if v_outcome in ('confirmed', 'paid_after_cancel') then
    update public.marketplace_payment_attempts set state = 'paid' where id = t.id;
  elsif v_outcome in ('mismatch', 'second_payment') then
    update public.marketplace_payment_attempts set state = 'review' where id = t.id;
    perform app.marketplace_notify_admins('marketplace_payouts.manage', 'marketplace.order.card_review', 'marketplace_order', o.id,
      '/admin/marketplace/receipts',
      jsonb_build_object('order_number', o.order_number, 'buyer_name', o.buyer_name,
        'vars_ar', jsonb_build_object('amount', app.marketplace_money(o.paid_now_egp, true)),
        'vars_en', jsonb_build_object('amount', app.marketplace_money(o.paid_now_egp, false))));
  end if;
  return jsonb_build_object('order_id', o.id, 'outcome', v_outcome);
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Grants
-- ---------------------------------------------------------------------------
revoke all on function app.marketplace_card_payment_on(), public.marketplace_card_attempt_start(uuid),
  public.marketplace_card_attempt_session(uuid, text, text), public.marketplace_card_attempt_get(uuid),
  public.marketplace_card_attempt_close(uuid), public.marketplace_card_payment_apply(uuid, text, text, numeric, text, text),
  public.marketplace_card_attempts_due(integer)
  from public, anon, authenticated, service_role;
grant execute on function public.marketplace_card_attempt_start(uuid) to authenticated;
grant execute on function public.marketplace_card_attempt_session(uuid, text, text), public.marketplace_card_attempt_get(uuid),
  public.marketplace_card_attempt_close(uuid), public.marketplace_card_payment_apply(uuid, text, text, numeric, text, text),
  public.marketplace_card_attempts_due(integer) to service_role;
