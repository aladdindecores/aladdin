-- Delivering an order paid to Aladdin (ADR-0046, stage 4): couriers, the 4-digit code, two attempts, and the cash couriers carry.
--
-- WHAT
--   1. The role "courier" and two permissions.
--   2. marketplace_order_handovers: the code of an order and its failed attempts. marketplace_cash_handovers: cash a courier gave back.
--   3. The state machine: nobody records a delivery without the buyer's code; delivering shares the money.
--   4. What a courier, a showroom, a buyer and an admin may do and see.
--
-- THE CODE IS SHOWN TO THE BUYER ONLY. No function returns it to anyone else, and no event or notification carries it.
-- Only orders with payment_terms_version follow this. Every other order keeps its answers.
-- Existing functions are patched as text; a patch that does not find its text exactly once stops the migration.

create or replace function pg_temp.patch_central_delivery(p_fn regprocedure, p_old text, p_new text)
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

-- ---------------------------------------------------------------------------
-- 1. Role and permissions
-- ---------------------------------------------------------------------------
insert into public.admin_permissions (key, resource, action, description, sort_order) values
  ('marketplace_couriers.manage', 'marketplace_couriers', 'manage',
   'Send Marketplace orders with Aladdin''s couriers and confirm the cash they bring back (Administrator and higher).', 125),
  ('marketplace_delivery.deliver', 'marketplace_delivery', 'deliver',
   'Deliver the Marketplace orders assigned to you (couriers).', 126)
on conflict (key) do nothing;
-- Rank 1: below every other role. The legacy "any staff" checks start at 2 (next statement), so a courier reads nothing through them.
insert into public.admin_roles (key, name, description, rank, scope_type, is_system) values
  ('courier', 'Courier', 'Delivers Marketplace orders for Aladdin. Sees the trips assigned to them only.', 1, 'platform', true)
on conflict (key) do nothing;
-- an Administrator holds the courier's permission because nobody can invite to a role that has more than they have
insert into public.admin_role_permissions (role_id, permission_key, is_locked)
select r.id, p.key, true
  from (values ('super_admin', 'marketplace_couriers.manage'), ('administrator', 'marketplace_couriers.manage'),
               ('super_admin', 'marketplace_delivery.deliver'), ('administrator', 'marketplace_delivery.deliver'),
               ('courier', 'marketplace_delivery.deliver')) as p(role, key)
  join public.admin_roles r on r.key = p.role
on conflict (role_id, permission_key) do nothing;

select pg_temp.patch_central_delivery('app.is_platform(public.platform_role)', 'when ''support''       then 1', 'when ''support''       then 2');
select pg_temp.patch_central_delivery('app.is_admin_staff()', '> 0;', '> 1;');

create function app.marketplace_is_courier(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_role_assignments a join public.admin_roles r on r.id = a.role_id join public.users u on u.id = a.user_id
                  where a.user_id = p_user and a.is_active and a.scope_type = 'platform' and r.key = 'courier' and r.status = 'active'
                    and u.status not in ('suspended', 'deactivated'));
$$;
comment on function app.marketplace_is_courier(uuid) is 'The person holds the courier role now.';

-- ---------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------
create table public.marketplace_order_handovers (
  order_id        uuid primary key references public.marketplace_orders (id) on delete restrict,
  code            text not null,
  wrong_tries     smallint not null default 0,
  matched_at      timestamptz,
  attempts        smallint not null default 0,
  next_attempt_on date,
  made_at         timestamptz not null default now(),
  constraint ck_mp_handovers_code check (code ~ '^[0-9]{4}$'),
  constraint ck_mp_handovers_tries check (wrong_tries between 0 and 5),
  constraint ck_mp_handovers_attempts check (attempts between 0 and 2)
);
comment on table public.marketplace_order_handovers is
  'The delivery code of an order paid to Aladdin (for its buyer only) and its failed delivery attempts. Five wrong codes block it until an admin makes a new one.';

create table public.marketplace_cash_handovers (
  id              uuid primary key default gen_random_uuid(),
  courier_user_id uuid not null references public.marketplace_couriers (user_id) on delete restrict,
  amount_egp      numeric(14, 2) not null,
  state           text not null default 'said',
  said_at         timestamptz not null default now(),
  decided_by      uuid references public.users (id) on delete set null,
  decided_at      timestamptz,
  constraint ck_mp_cash_handovers_amount check (amount_egp > 0),
  constraint ck_mp_cash_handovers_state check (state in ('said', 'confirmed', 'refused') and (state = 'said') = (decided_at is null))
);
comment on table public.marketplace_cash_handovers is
  'A courier says they gave Aladdin the cash they carry. It stays on them until an admin counts it and confirms.';
create unique index uq_mp_cash_handovers_open on public.marketplace_cash_handovers (courier_user_id) where state = 'said';
create index ix_mp_cash_handovers_courier on public.marketplace_cash_handovers (courier_user_id, said_at desc);

alter table public.marketplace_order_handovers enable row level security;
alter table public.marketplace_cash_handovers enable row level security;
revoke all on public.marketplace_order_handovers, public.marketplace_cash_handovers from public, anon, authenticated, service_role;

alter table public.marketplace_order_events
  drop constraint ck_mp_order_events_role,
  add constraint ck_mp_order_events_role check (actor_role in ('buyer', 'seller', 'system', 'admin', 'courier'));

-- ---------------------------------------------------------------------------
-- 3. Notifications
-- ---------------------------------------------------------------------------
select pg_temp.extend_in_check('public.notifications'::regclass, 'ck_notifications_event_type_known', 'event_type',
  array['marketplace.order.courier_needed', 'marketplace.order.code_blocked', 'marketplace.order.on_the_way', 'marketplace.order.second_attempt',
        'marketplace.order.new_code', 'marketplace.order.not_delivered', 'marketplace.order.delivered_to_buyer', 'marketplace.order.coming_back',
        'marketplace.courier.trip', 'marketplace.courier.trip_cancelled', 'marketplace.courier.cash_handed',
        'marketplace.courier.cash_confirmed', 'marketplace.courier.cash_refused']);
insert into public.notification_templates
  (key, event_type, variables, default_title_ar, default_body_ar, default_title_en, default_body_en) values
  ('marketplace.order.courier_needed', 'marketplace.order.courier_needed', array['order_number', 'showroom_name'],
   'طلب ينتظر مندوبًا', 'جهّز {showroom_name} الطلب {order_number}. اختر المندوب الذي سيوصله.',
   'An order needs a courier', '{showroom_name} has order {order_number} ready. Choose the courier who will deliver it.'),
  ('marketplace.order.code_blocked', 'marketplace.order.code_blocked', array['order_number', 'showroom_name'],
   'توقف رمز تسليم', 'أُدخل رمز خاطئ خمس مرات للطلب {order_number}. تأكد مما حدث، ثم أنشئ رمزًا جديدًا.',
   'A delivery code was blocked', 'A wrong code was entered five times for order {order_number}. Check what happened, then make a new code.'),
  ('marketplace.order.on_the_way', 'marketplace.order.on_the_way', array['order_number', 'showroom_name'],
   'طلبك في الطريق إليك', 'خرج طلبك {order_number} للتوصيل. ستجد رمز التسليم في صفحة الطلب. أعطه لمن يسلّمك المنتج بعد أن تراه، وليس قبل ذلك.',
   'Your order is on its way', 'Your order {order_number} is out for delivery. The delivery code is on the order page. Give it only after you see the product.'),
  ('marketplace.order.second_attempt', 'marketplace.order.second_attempt', array['order_number', 'message'],
   'لم نتمكن من الوصول إليك', 'حاولنا توصيل طلبك {order_number} ولم نصل إليك. سنحاول مرة ثانية وأخيرة يوم {message}.',
   'We could not reach you', 'We tried to deliver your order {order_number} and could not reach you. We will try a second and last time on {message}.'),
  ('marketplace.order.new_code', 'marketplace.order.new_code', array['order_number'],
   'رمز تسليم جديد', 'أنشأنا رمزًا جديدًا للطلب {order_number}. ستجده في صفحة الطلب، والرمز القديم لم يعد يعمل.',
   'A new delivery code', 'We made a new code for order {order_number}. It is on the order page, and the old one no longer works.'),
  ('marketplace.order.not_delivered', 'marketplace.order.not_delivered', array['order_number', 'showroom_name'],
   'لم يتم تسليم طلبك', 'لم يتم تسليم الطلب {order_number}، وسيعود إلى {showroom_name}.',
   'Your order was not delivered', 'Order {order_number} was not delivered and is going back to {showroom_name}.'),
  ('marketplace.order.delivered_to_buyer', 'marketplace.order.delivered_to_buyer', array['order_number', 'buyer_name'],
   'وصل الطلب للزبون', 'سلّم مندوب علاء الدين الطلب {order_number} إلى {buyer_name}.',
   'The buyer has the order', 'Aladdin''s courier delivered order {order_number} to {buyer_name}.'),
  ('marketplace.order.coming_back', 'marketplace.order.coming_back', array['order_number', 'buyer_name'],
   'طلب عائد إليك', 'لم يستلم {buyer_name} الطلب {order_number}. سيعيده المندوب إليك.',
   'An order is coming back', '{buyer_name} did not take order {order_number}. The courier will bring it back to you.'),
  ('marketplace.courier.trip', 'marketplace.courier.trip', array['order_number', 'showroom_name'],
   'مشوار جديد', 'لديك مشوار جديد: الطلب {order_number} من {showroom_name}.',
   'A new trip', 'You have a new trip: order {order_number} from {showroom_name}.'),
  ('marketplace.courier.trip_cancelled', 'marketplace.courier.trip_cancelled', array['order_number'],
   'أُلغي المشوار', 'لا تذهب لاستلام الطلب {order_number}. لم يعد هذا المشوار معك.',
   'Trip cancelled', 'Do not collect order {order_number}. This trip is no longer yours.'),
  ('marketplace.courier.cash_handed', 'marketplace.courier.cash_handed', array['courier_name', 'amount'],
   'كاش ينتظر التأكيد', 'يقول {courier_name} إنه سلّم {amount}. عدّ المبلغ ثم أكّد.',
   'Cash to confirm', '{courier_name} says they handed over {amount}. Count it, then confirm.'),
  ('marketplace.courier.cash_confirmed', 'marketplace.courier.cash_confirmed', array['amount'],
   'وصل الكاش', 'أكدت الإدارة استلام {amount} منك.',
   'Cash received', 'The team confirmed receiving {amount} from you.'),
  ('marketplace.courier.cash_refused', 'marketplace.courier.cash_refused', array['amount'],
   'لم يصل الكاش', 'لم تستلم الإدارة {amount}، ويظل المبلغ عليك. تواصل معها.',
   'Cash not received', 'The team did not receive {amount}, so it is still recorded on you. Contact them.')
on conflict (key) do nothing;

select pg_temp.patch_central_delivery('app.marketplace_order_notify(uuid, text, jsonb)',
  E'  if p_event = ''refund_due'' or',
  E'  if p_event in (''courier_needed'', ''code_blocked'') then\n'
  || E'    perform app.marketplace_notify_admins(''marketplace_couriers.manage'', v_key, ''marketplace_order'', o.id, ''/admin/marketplace/couriers'',\n'
  || E'      jsonb_build_object(''order_number'', o.order_number, ''showroom_name'', (select org.name from public.organizations org where org.id = o.seller_organization_id)));\n'
  || E'    return;\n  end if;\n'
  || E'  if p_event = ''refund_due'' or');
select pg_temp.patch_central_delivery('app.marketplace_order_notify(uuid, text, jsonb)',
  '''receipt_resubmitted'', ''reminder_seller_start'') then', '''receipt_resubmitted'', ''reminder_seller_start'', ''delivered_to_buyer'', ''coming_back'') then');

create function app.marketplace_courier_notify(p_order uuid, p_courier uuid, p_event text)
returns void language sql security definer set search_path = '' as $$
  select app.notify_from_template(p_courier, null, 'marketplace.courier.' || p_event, 'marketplace_order', o.id, '/courier',
           jsonb_build_object('order_number', o.order_number, 'showroom_name', org.name))
    from public.marketplace_orders o join public.organizations org on org.id = o.seller_organization_id where o.id = p_order;
$$;

-- ---------------------------------------------------------------------------
-- 4. The code and the attempts
-- ---------------------------------------------------------------------------
create function app.marketplace_handover_code_new(p_order uuid)
returns void language sql security definer set search_path = '' as $$
  insert into public.marketplace_order_handovers as h (order_id, code)
  values (p_order, lpad((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint % 10000)::text, 4, '0'))
  on conflict (order_id) do update set code = excluded.code, wrong_tries = 0, matched_at = null, made_at = now();
$$;
comment on function app.marketplace_handover_code_new(uuid) is 'Makes the code of an order, or replaces it. Returns nothing on purpose: only the buyer''s order page shows it.';

-- What follows each step of an order paid to Aladdin. Called by app.marketplace_order_apply after the order changed.
create function app.marketplace_delivery_follow(p_old public.marketplace_orders, p_action text, p_status text, p_actor uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_by text := app.marketplace_order_carrier(p_old);
  j    public.marketplace_courier_jobs;
begin
  select * into j from public.marketplace_courier_jobs where order_id = p_old.id and kind = 'delivery' and closed_at is null for update;
  if p_status = 'shipped' and p_old.status <> 'shipped' or p_status = 'ready' and v_by = 'pickup' and p_old.status <> 'ready' then
    perform app.marketplace_handover_code_new(p_old.id);
  elsif p_action = 'mark_delivered' then
    perform app.marketplace_order_settle(p_old.id, j.courier_user_id, p_actor);
    update public.marketplace_courier_jobs set state = 'done', closed_at = now() where id = j.id;
    if v_by = 'aladdin' then perform app.marketplace_order_notify(p_old.id, 'delivered_to_buyer'); end if;
  elsif p_status = 'delivery_failed' then
    update public.marketplace_courier_jobs set state = 'bringing_back' where id = j.id;
    if v_by = 'aladdin' then perform app.marketplace_order_notify(p_old.id, 'coming_back'); end if;
  elsif p_status = 'returned' then
    update public.marketplace_courier_jobs set state = 'failed', closed_at = now() where id = j.id;
    perform app.marketplace_order_refused(p_old.id, p_actor);
  elsif p_status = 'cancelled' and j.id is not null then
    update public.marketplace_courier_jobs set state = 'cancelled', closed_at = now() where id = j.id;
    perform app.marketplace_courier_notify(p_old.id, j.courier_user_id, 'trip_cancelled');
  end if;
end;
$$;

-- The state machine.
select pg_temp.patch_central_delivery('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)',
  'if p_actor_role not in (''buyer'', ''seller'', ''system'', ''admin'') then', 'if p_actor_role not in (''buyer'', ''seller'', ''system'', ''admin'', ''courier'') then');
select pg_temp.patch_central_delivery('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)',
  E'  v_carrier text;\n', E'  v_carrier text;\n  v_by      text;          -- who delivers an order paid to Aladdin; null for any other order\n');
select pg_temp.patch_central_delivery('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)',
  E'  case p_action\n    when ''start_preparing'' then',
  E'  if o.payment_terms_version is not null then\n'
  || E'    v_by := app.marketplace_order_carrier(o);\n'
  || E'    -- the cash is recorded by the delivery itself, and a showroom does not report what Aladdin''s courier did\n'
  || E'    if p_action = ''collect_payment'' or (v_by = ''aladdin'' and p_actor_role = ''seller''\n'
  || E'         and p_action in (''mark_shipped'', ''attempt_failed'', ''mark_delivered'', ''mark_delivery_failed'', ''mark_returned_to_stock'')) then\n'
  || E'      raise exception ''mp:invalid_transition'' using errcode = ''23514'';\n    end if;\n'
  || E'    if p_action = ''mark_delivered'' and o.status <> ''delivered''\n'
  || E'       and not exists (select 1 from public.marketplace_order_handovers h where h.order_id = o.id and h.matched_at is not null) then\n'
  || E'      raise exception ''mp:code_required'' using errcode = ''23514'';\n    end if;\n  end if;\n\n'
  || E'  case p_action\n    when ''start_preparing'' then');
select pg_temp.patch_central_delivery('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)',
  'when o.fulfilment = ''pickup'' then ''ready_pickup'' end;', 'when o.fulfilment = ''pickup'' then ''ready_pickup'' when v_by = ''aladdin'' then ''courier_needed'' end;');
select pg_temp.patch_central_delivery('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)',
  'v_event := ''shipped''; v_notify := ''shipped'';', 'v_event := ''shipped''; v_notify := case when v_by is null then ''shipped'' else ''on_the_way'' end;');
select pg_temp.patch_central_delivery('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)',
  E'v_event := ''delivered''; v_notify := ''delivered'';',
  E'v_event := ''delivered''; v_notify := ''delivered'';\n'
  || E'        if v_by is not null and coalesce(o.balance_due_egp, 0) > 0 then v_pay := ''collected''; end if;');
select pg_temp.patch_central_delivery('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)',
  E'    when ''mark_delivery_failed'' then\n',
  E'    -- only through app.marketplace_order_not_delivered, which counts the attempts\n'
  || E'    when ''attempt_failed'' then\n'
  || E'      if v_by is null or o.status <> ''shipped'' then raise exception ''mp:invalid_transition'' using errcode = ''23514''; end if;\n'
  || E'      v_event := ''delivery_attempt_failed''; v_notify := ''second_attempt''; v_event_payload := v_payload;\n\n'
  || E'    when ''mark_delivery_failed'' then\n');
select pg_temp.patch_central_delivery('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)',
  E'        v_status := ''delivery_failed''; v_event := ''delivery_failed'';\n',
  E'        v_status := ''delivery_failed''; v_event := ''delivery_failed'';\n'
  || E'        if v_by in (''aladdin'', ''seller'') then v_notify := ''not_delivered''; end if;\n'
  || E'        if v_by is not null then v_event_payload := v_payload; end if;\n');
select pg_temp.patch_central_delivery('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)',
  '(p_action = ''cancel_by_buyer'' and o.status in (''awaiting_payment'', ''new''))',
  '(p_action = ''cancel_by_buyer'' and (o.status in (''awaiting_payment'', ''new'') or (o.status = ''preparing'' and v_by is not null)))');
select pg_temp.patch_central_delivery('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)',
  E'  if p_action = ''confirm_payment'' then\n    perform app.marketplace_timer_open(',
  E'  if v_by is not null then\n    perform app.marketplace_delivery_follow(o, p_action, v_status, p_actor);\n  end if;\n'
  || E'  if p_action = ''confirm_payment'' then\n    perform app.marketplace_timer_open(');

-- Hands an order over against its code. A wrong code is an answer, not an error: an error would undo the count.
create function app.marketplace_order_hand_over(p_order uuid, p_code text, p_role text, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o      public.marketplace_orders;
  h      public.marketplace_order_handovers;
  v_code text := translate(btrim(coalesce(p_code, '')), '٠١٢٣٤٥٦٧٨٩', '0123456789');
begin
  select * into o from public.marketplace_orders where id = p_order for update;
  if o.status = 'delivered' then
    return jsonb_build_object('ok', true);
  end if;
  select * into h from public.marketplace_order_handovers where order_id = o.id for update;
  if h.order_id is null or o.payment_terms_version is null or o.status <> (case when o.fulfilment = 'pickup' then 'ready' else 'shipped' end) then
    raise exception 'mp:invalid_transition' using errcode = '23514';
  end if;
  if h.wrong_tries >= 5 then
    return jsonb_build_object('ok', false, 'code', 'code_blocked');
  end if;
  if v_code !~ '^[0-9]{4}$' then
    return jsonb_build_object('ok', false, 'code', 'code_wrong', 'tries_left', 5 - h.wrong_tries);
  end if;
  if v_code <> h.code then
    update public.marketplace_order_handovers set wrong_tries = h.wrong_tries + 1 where order_id = o.id;
    if h.wrong_tries + 1 >= 5 then
      perform app.marketplace_order_notify(o.id, 'code_blocked');
      return jsonb_build_object('ok', false, 'code', 'code_blocked');
    end if;
    return jsonb_build_object('ok', false, 'code', 'code_wrong', 'tries_left', 4 - h.wrong_tries);
  end if;
  update public.marketplace_order_handovers set matched_at = now() where order_id = o.id;
  perform app.marketplace_order_apply(o.id, 'mark_delivered', p_role, p_actor, null);
  return jsonb_build_object('ok', true);
end;
$$;

-- p_reason: no_answer (a new date the first time, back to the showroom the second) | refused.
create function app.marketplace_order_not_delivered(p_order uuid, p_reason text, p_role text, p_actor uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o       public.marketplace_orders;
  h       public.marketplace_order_handovers;
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_why   text;
begin
  if p_reason is null or p_reason not in ('no_answer', 'refused') then
    raise exception 'mp:invalid_payload' using errcode = '22023';
  end if;
  select * into o from public.marketplace_orders where id = p_order for update;
  select * into h from public.marketplace_order_handovers where order_id = o.id for update;
  if h.order_id is null or o.status <> (case when o.fulfilment = 'pickup' then 'ready' else 'shipped' end) then
    raise exception 'mp:invalid_transition' using errcode = '23514';
  end if;
  if o.fulfilment = 'pickup' then
    -- the goods never left the showroom
    perform app.marketplace_order_apply(o.id, 'mark_delivery_failed', p_role, p_actor, '{"reason":"not_received"}');
    perform app.marketplace_order_apply(o.id, 'mark_returned_to_stock', p_role, p_actor, null);
    return;
  end if;
  if p_reason = 'no_answer' and h.next_attempt_on > v_today then
    raise exception 'mp:attempt_too_early' using errcode = '23514';     -- the buyer was promised another day
  end if;
  v_why := case when p_reason = 'no_answer' and h.attempts >= 1 then 'not_received' else p_reason end;
  update public.marketplace_order_handovers
     set attempts = least(h.attempts + 1, 2), next_attempt_on = case when v_why = 'no_answer' then v_today + 1 end where order_id = o.id;
  update public.marketplace_courier_jobs
     set attempts = attempts + 1, fail_reason = v_why, next_attempt_on = case when v_why = 'no_answer' then v_today + 1 end
   where order_id = o.id and kind = 'delivery' and closed_at is null;
  if v_why = 'no_answer' then
    perform app.marketplace_order_apply(o.id, 'attempt_failed', p_role, p_actor, jsonb_build_object('reason', v_why,
      'message_ar', app.marketplace_date_range(v_today + 1, v_today + 1, true), 'message_en', app.marketplace_date_range(v_today + 1, v_today + 1, false)));
  else
    perform app.marketplace_order_apply(o.id, 'mark_delivery_failed', p_role, p_actor, jsonb_build_object('reason', v_why));
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Buttons and the "handover" part of the order document
-- ---------------------------------------------------------------------------
create function app.marketplace_order_actions_central(p_order public.marketplace_orders, p_for text)
returns text[] language sql immutable set search_path = '' as $$
  select case p_for
    when 'buyer' then
      case when p_order.status in ('awaiting_payment', 'new', 'preparing') then array['cancel'] else '{}'::text[] end
      || case when p_order.status = 'awaiting_payment' and p_order.payment_status = 'receipt_disputed' then array['resubmit_receipt'] else '{}'::text[] end
    when 'seller' then
      case p_order.status
        when 'new' then array['start_preparing', 'cancel']
        when 'preparing' then array['mark_ready', 'cancel']
        when 'ready' then case app.marketplace_order_carrier(p_order) when 'pickup' then array['mark_delivered', 'cancel', 'mark_delivery_failed']
                                                                      when 'seller' then array['mark_shipped', 'cancel'] else array['cancel'] end
        when 'shipped' then case app.marketplace_order_carrier(p_order) when 'seller' then array['mark_delivered', 'mark_delivery_failed'] else '{}'::text[] end
        when 'delivery_failed' then case app.marketplace_order_carrier(p_order) when 'aladdin' then '{}'::text[] else array['mark_returned_to_stock'] end
        else '{}'::text[] end
    else '{}'::text[] end;
$$;
select pg_temp.patch_central_delivery('app.marketplace_order_actions(uuid, text)',
  E'  v_ip := o.payment_method in (''instapay_full'', ''instapay_deposit'');\n',
  E'  if o.payment_terms_version is not null then\n'
  || E'    return app.marketplace_order_actions_central(o, p_for) || app.marketplace_order_extra_actions(p_order, p_for);\n  end if;\n'
  || E'  v_ip := o.payment_method in (''instapay_full'', ''instapay_deposit'');\n');

create or replace function app.marketplace_order_handover_json(p_order uuid, p_for text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
      'by', app.marketplace_order_carrier(o),
      'collect_egp', case when o.payment_status in ('collected', 'not_collected') then 0 else coalesce(o.balance_due_egp, 0) end,
      'attempts', coalesce(h.attempts, 0), 'next_attempt_on', h.next_attempt_on,
      'code_blocked', coalesce(h.wrong_tries >= 5, false),
      'courier_name', c.display_name, 'trip', j.state)
    -- an admin who opens the buyer's account ("view as") is not the buyer
    || case when p_for = 'buyer' and app.view_as_state_for_policy() = 'none' and h.wrong_tries < 5
                 and o.status = case when o.fulfilment = 'pickup' then 'ready' else 'shipped' end
            then jsonb_build_object('code', h.code) else '{}'::jsonb end
    from public.marketplace_orders o
    left join public.marketplace_order_handovers h on h.order_id = o.id
    left join public.marketplace_courier_jobs j on j.order_id = o.id and j.kind = 'delivery' and j.closed_at is null
    left join public.marketplace_couriers c on c.user_id = j.courier_user_id
   where o.id = p_order and o.payment_terms_version is not null and o.status in ('ready', 'shipped', 'delivery_failed');
$$;
comment on function app.marketplace_order_handover_json(uuid, text) is
  'The "handover" part of the order document: who brings the order, what is paid in cash, the attempts. The key "code" exists in the buyer''s own document only.';

-- The showroom hands over its own deliveries and pickups. handover_result says when the code was wrong.
create function app.marketplace_seller_hand_over(p_order uuid, p_action text, p_payload jsonb, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb := '{"ok":true}';
begin
  if p_action = 'mark_delivered' then
    v_result := app.marketplace_order_hand_over(p_order, p_payload ->> 'code', 'seller', p_actor);
  else
    perform app.marketplace_order_not_delivered(p_order, coalesce(p_payload ->> 'reason', 'no_answer'), 'seller', p_actor);
  end if;
  return app.marketplace_order_document_v2(p_order, 'seller') || jsonb_build_object('handover_result', v_result);
end;
$$;
select pg_temp.patch_central_delivery('public.marketplace_seller_order_action(uuid, text, jsonb)',
  E'  return app.marketplace_order_apply(o.id, v_action, ''seller''',
  E'  if o.payment_terms_version is not null and app.marketplace_order_carrier(o) <> ''aladdin'' and v_action in (''mark_delivered'', ''mark_delivery_failed'') then\n'
  || E'    return app.marketplace_seller_hand_over(o.id, v_action, coalesce(p_payload, ''{}''::jsonb), (select auth.uid()));\n  end if;\n'
  || E'  return app.marketplace_order_apply(o.id, v_action, ''seller''');

-- ---------------------------------------------------------------------------
-- 6. Trips
-- ---------------------------------------------------------------------------
create function app.marketplace_trip_json(p_order uuid, p_return uuid, p_contacts boolean)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('kind', case when p_return is null then 'delivery' else 'return' end, 'order_id', o.id, 'return_id', p_return,
      'order_number', o.order_number,
      'showroom', jsonb_build_object('name', org.name, 'phone', case when p_contacts then org.contact_phone end,
        'address_ar', b.address_ar, 'address_en', b.address_en, 'governorate_key', b.governorate_key, 'area_key', b.city_key),
      'buyer', jsonb_build_object('name', o.buyer_name, 'phone', case when p_contacts then o.buyer_phone end, 'governorate_key', o.governorate_key,
        'area_key', o.area_key, 'address_text', o.address_text, 'address_snapshot', o.address_snapshot, 'latitude', o.latitude, 'longitude', o.longitude,
        'note', case when p_contacts then o.buyer_note end),
      'collect_egp', case when p_return is not null or o.payment_status in ('collected', 'not_collected') then 0 else coalesce(o.balance_due_egp, 0) end,
      'attempts', coalesce(h.attempts, 0), 'next_attempt_on', h.next_attempt_on,
      'items', (select jsonb_agg(jsonb_build_object('name_ar', i.name_ar, 'name_en', i.name_en, 'quantity', coalesce(ri.quantity, i.quantity)) order by i.created_at, i.sku)
                  from public.marketplace_order_items i
                  left join public.marketplace_return_items ri on ri.order_item_id = i.id and ri.return_id = p_return
                 where i.order_id = o.id and (p_return is null or ri.quantity > 0)))
    from public.marketplace_orders o join public.organizations org on org.id = o.seller_organization_id
    left join public.marketplace_order_handovers h on h.order_id = o.id and p_return is null
    left join lateral (select br.* from public.marketplace_order_items i join public.marketplace_stock_locations l on l.id = i.location_id
                         join public.branches br on br.id = l.branch_id where i.order_id = o.id order by i.created_at limit 1) lb on true
    left join lateral (select br.* from public.branches br where br.organization_id = o.seller_organization_id and br.is_active and br.deleted_at is null
                        order by br.id = lb.id desc nulls last, br.created_at limit 1) b on true
   where o.id = p_order;
$$;
comment on function app.marketplace_trip_json(uuid, uuid, boolean) is 'One trip as a courier or an admin reads it: from where, to whom, what to collect. Never the code.';

create function app.marketplace_job_assign(p_kind text, p_order uuid, p_return uuid, p_courier uuid, p_actor uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  o    public.marketplace_orders;
  j    public.marketplace_courier_jobs;
  v_id uuid;
begin
  if p_kind is null or p_kind not in ('delivery', 'return') or (p_kind = 'return') <> (p_return is not null) then
    raise exception 'mp:invalid_payload' using errcode = '22023';
  end if;
  select * into o from public.marketplace_orders where id = p_order for update;
  if not found or o.payment_terms_version is null or app.marketplace_order_carrier(o) <> 'aladdin' then
    raise exception 'mp:invalid_transition' using errcode = '23514';
  end if;
  select * into j from public.marketplace_courier_jobs
   where order_id = o.id and kind = p_kind and return_id is not distinct from p_return and closed_at is null for update;
  if j.id is null and not (p_kind = 'delivery' and o.status = 'ready'
       or p_kind = 'return' and exists (select 1 from public.marketplace_return_requests r where r.id = p_return and r.order_id = o.id and r.status = 'approved')) then
    raise exception 'mp:invalid_transition' using errcode = '23514';
  end if;
  if j.courier_user_id = p_courier then
    return j.id;
  end if;
  if not app.marketplace_is_courier(p_courier) or exists (select 1 from public.marketplace_couriers c where c.user_id = p_courier and not c.is_active) then
    raise exception 'mp:courier_unavailable' using errcode = '23514';
  end if;
  insert into public.marketplace_couriers (user_id, display_name, phone_e164, added_by)
  select u.id, case when char_length(btrim(p.display_name)) >= 2 then left(btrim(p.display_name), 100) else 'Courier' end, p.phone_e164, p_actor
    from public.users u left join public.profiles p on p.user_id = u.id where u.id = p_courier
  on conflict (user_id) do nothing;
  if j.id is not null then
    update public.marketplace_courier_jobs set state = 'cancelled', closed_at = now() where id = j.id;
    perform app.marketplace_courier_notify(o.id, j.courier_user_id, 'trip_cancelled');
  end if;
  -- goods already on the road change hands at the point they are at
  insert into public.marketplace_courier_jobs (kind, order_id, return_id, courier_user_id, state, attempts, next_attempt_on, fail_reason, assigned_by, picked_up_at)
  values (p_kind, o.id, p_return, p_courier, coalesce(j.state, 'assigned'), coalesce(j.attempts, 0), j.next_attempt_on, j.fail_reason, p_actor, j.picked_up_at)
  returning id into v_id;
  perform app.marketplace_courier_notify(o.id, p_courier, 'trip');
  return v_id;
end;
$$;
comment on function app.marketplace_job_assign(text, uuid, uuid, uuid, uuid) is
  'Gives a ready order or an approved return to a courier, or moves an open trip to another courier.';

-- ---------------------------------------------------------------------------
-- 7. The courier
-- ---------------------------------------------------------------------------
create function public.marketplace_courier_board()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := app.marketplace_assert_admin_permission('marketplace_delivery.deliver');
begin
  return jsonb_build_object(
    'today', (now() at time zone 'Africa/Cairo')::date,
    'cash_egp', app.marketplace_ledger_courier_cash(v_uid),
    'handed', (select jsonb_build_object('amount_egp', h.amount_egp, 'at', h.said_at) from public.marketplace_cash_handovers h where h.courier_user_id = v_uid and h.state = 'said'),
    'trips', coalesce((select jsonb_agg(app.marketplace_trip_json(j.order_id, j.return_id, true)
                || jsonb_build_object('id', j.id, 'state', j.state)
                || case when j.kind = 'return' then jsonb_build_object('attempts', j.attempts, 'next_attempt_on', j.next_attempt_on) else '{}'::jsonb end
                order by j.next_attempt_on nulls first, j.assigned_at, j.id)
               from public.marketplace_courier_jobs j where j.courier_user_id = v_uid and j.closed_at is null), '[]'::jsonb));
end;
$$;

-- p_step: picked_up | delivered (needs the code) | no_answer | refused | brought_back
create function public.marketplace_courier_step(p_job_id uuid, p_step text, p_code text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.marketplace_assert_admin_permission('marketplace_delivery.deliver');
  j     public.marketplace_courier_jobs;
  v_result jsonb := '{"ok":true}';
begin
  select * into j from public.marketplace_courier_jobs where id = p_job_id and courier_user_id = v_uid;
  if not found then
    raise exception 'mp:not_found' using errcode = '42501';
  end if;
  -- the order first, then the trip: the same order of locks as a cancellation
  perform 1 from public.marketplace_orders where id = j.order_id for update;
  select * into j from public.marketplace_courier_jobs where id = p_job_id for update;
  if p_step = 'picked_up' and j.state = 'picked_up' or p_step = 'delivered' and j.kind = 'delivery' and j.state = 'done' or p_step = 'brought_back' and j.state in ('failed', 'done') then
    return v_result;                                                      -- pressed twice
  end if;
  if j.closed_at is not null then
    raise exception 'mp:invalid_transition' using errcode = '23514';
  end if;

  if p_step = 'picked_up' and j.state = 'assigned' then
    update public.marketplace_courier_jobs set state = 'picked_up', picked_up_at = now(), next_attempt_on = null where id = j.id;
    if j.kind = 'delivery' then
      perform app.marketplace_order_apply(j.order_id, 'mark_shipped', 'courier', v_uid, null);
    else
      perform app.marketplace_return_courier_step(j.return_id, 'picked_up', v_uid);
    end if;
  elsif j.kind = 'delivery' and j.state = 'picked_up' and p_step = 'delivered' then
    v_result := app.marketplace_order_hand_over(j.order_id, p_code, 'courier', v_uid);
  elsif j.kind = 'delivery' and j.state = 'picked_up' and p_step in ('no_answer', 'refused') then
    perform app.marketplace_order_not_delivered(j.order_id, p_step, 'courier', v_uid);
  elsif j.kind = 'delivery' and j.state = 'bringing_back' and p_step = 'brought_back' then
    perform app.marketplace_order_apply(j.order_id, 'mark_returned_to_stock', 'courier', v_uid, null);
  elsif j.kind = 'return' and j.state = 'assigned' and p_step = 'no_answer' then
    update public.marketplace_courier_jobs set attempts = least(attempts + 1, 10), fail_reason = 'no_answer',
           next_attempt_on = (now() at time zone 'Africa/Cairo')::date + 1 where id = j.id;
  elsif j.kind = 'return' and j.state = 'picked_up' and p_step = 'brought_back' then
    update public.marketplace_courier_jobs set state = 'done', closed_at = now() where id = j.id;
    perform app.marketplace_return_courier_step(j.return_id, 'done', v_uid);
  else
    raise exception 'mp:invalid_transition' using errcode = '23514';
  end if;
  return v_result;
end;
$$;
comment on function public.marketplace_courier_step(uuid, text, text) is
  'One step of the caller''s own trip. A wrong code answers {ok:false, code:"code_wrong", tries_left} so that the count is kept.';

create function public.marketplace_courier_cash_handed()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := app.marketplace_assert_admin_permission('marketplace_delivery.deliver');
  v_name text;
  v_cash numeric;
begin
  -- one statement at a time per courier
  select c.display_name into v_name from public.marketplace_couriers c where c.user_id = v_uid for update;
  v_cash := app.marketplace_ledger_courier_cash(v_uid);
  if v_name is null or v_cash <= 0 or exists (select 1 from public.marketplace_cash_handovers h where h.courier_user_id = v_uid and h.state = 'said') then
    raise exception 'mp:nothing_to_hand' using errcode = '23514';
  end if;
  insert into public.marketplace_cash_handovers (courier_user_id, amount_egp) values (v_uid, v_cash);
  perform app.marketplace_notify_admins('marketplace_couriers.manage', 'marketplace.courier.cash_handed', 'marketplace_courier', v_uid, '/admin/marketplace/couriers',
    jsonb_build_object('courier_name', v_name, 'vars_ar', jsonb_build_object('amount', app.marketplace_money(v_cash, true)),
      'vars_en', jsonb_build_object('amount', app.marketplace_money(v_cash, false))));
  return jsonb_build_object('ok', true, 'amount_egp', v_cash);
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. The admin
-- ---------------------------------------------------------------------------
create function public.admin_marketplace_couriers()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.marketplace_assert_admin_permission('marketplace_couriers.manage');
  return jsonb_build_object(
    'waiting', coalesce((select jsonb_agg(app.marketplace_trip_json(w.order_id, w.return_id, false) || jsonb_build_object('since', w.since) order by w.since, w.order_id) from (
        select o.id as order_id, null::uuid as return_id, o.ready_at as since from public.marketplace_orders o
         where o.payment_terms_version is not null and o.status = 'ready' and app.marketplace_order_carrier(o) = 'aladdin'
           and not exists (select 1 from public.marketplace_courier_jobs j where j.order_id = o.id and j.kind = 'delivery' and j.closed_at is null)
        union all
        select o.id, r.id, r.updated_at from public.marketplace_return_requests r join public.marketplace_orders o on o.id = r.order_id
         where r.status = 'approved' and o.payment_terms_version is not null and app.marketplace_order_carrier(o) = 'aladdin'
           and not exists (select 1 from public.marketplace_courier_jobs j where j.return_id = r.id and j.closed_at is null)
        order by 3 limit 200) w), '[]'::jsonb),
    'out', coalesce((select jsonb_agg(app.marketplace_trip_json(j.order_id, j.return_id, false)
              || jsonb_build_object('id', j.id, 'state', j.state, 'courier_user_id', j.courier_user_id, 'since', coalesce(j.picked_up_at, j.assigned_at)) order by j.assigned_at, j.id)
             from public.marketplace_courier_jobs j where j.closed_at is null), '[]'::jsonb),
    'blocked', coalesce((select jsonb_agg(jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'buyer_name', o.buyer_name,
              'seller_name', (select org.name from public.organizations org where org.id = o.seller_organization_id), 'by', app.marketplace_order_carrier(o)) order by h.made_at)
             from public.marketplace_order_handovers h join public.marketplace_orders o on o.id = h.order_id
            where h.wrong_tries >= 5 and o.status in ('ready', 'shipped')), '[]'::jsonb),
    'couriers', coalesce((select jsonb_agg(jsonb_build_object('user_id', x.id, 'name', coalesce(c.display_name, p.display_name), 'phone', coalesce(c.phone_e164, p.phone_e164),
              'is_active', coalesce(c.is_active, true), 'has_role', x.has_role,
              'open_trips', (select count(*) from public.marketplace_courier_jobs j where j.courier_user_id = x.id and j.closed_at is null),
              'cash_egp', x.cash, 'handed', (select jsonb_build_object('id', h.id, 'amount_egp', h.amount_egp, 'at', h.said_at)
                                               from public.marketplace_cash_handovers h where h.courier_user_id = x.id and h.state = 'said'))
              order by coalesce(c.display_name, p.display_name), x.id)
             from (select u.id, app.marketplace_is_courier(u.id) as has_role, app.marketplace_ledger_courier_cash(u.id) as cash
                     from public.users u
                    where u.id in (select a.user_id from public.admin_role_assignments a join public.admin_roles r on r.id = a.role_id where r.key = 'courier' and a.is_active
                                   union select c0.user_id from public.marketplace_couriers c0)) x
             left join public.marketplace_couriers c on c.user_id = x.id
             left join public.profiles p on p.user_id = x.id
            -- someone who left stays on the list while they still hold an order or cash
            where x.has_role or x.cash <> 0 or exists (select 1 from public.marketplace_courier_jobs j where j.courier_user_id = x.id and j.closed_at is null)), '[]'::jsonb));
end;
$$;

create function public.admin_marketplace_trip_assign(p_order_id uuid, p_return_id uuid, p_courier uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.marketplace_assert_admin_permission('marketplace_couriers.manage');
begin
  perform app.marketplace_job_assign(case when p_return_id is null then 'delivery' else 'return' end, p_order_id, p_return_id, p_courier, v_uid);
end;
$$;

create function public.admin_marketplace_courier_set(p_user_id uuid, p_name text, p_phone text, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := app.marketplace_assert_admin_permission('marketplace_couriers.manage');
  v_name  text := btrim(coalesce(p_name, ''));
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
begin
  if char_length(v_name) not between 2 and 100 or v_name ~ '[[:cntrl:]]' or p_active is null or v_phone !~ '^\+[0-9]{8,15}$' then
    raise exception 'mp:invalid_payload' using errcode = '22023';
  end if;
  if not app.marketplace_is_courier(p_user_id) and not exists (select 1 from public.marketplace_couriers c where c.user_id = p_user_id) then
    raise exception 'mp:courier_unavailable' using errcode = '23514';
  end if;
  insert into public.marketplace_couriers (user_id, display_name, phone_e164, is_active, added_by) values (p_user_id, v_name, v_phone, p_active, v_uid)
  on conflict (user_id) do update set display_name = excluded.display_name, phone_e164 = excluded.phone_e164, is_active = excluded.is_active;
end;
$$;

create function public.admin_marketplace_cash_review(p_handover_id uuid, p_received boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.marketplace_assert_admin_permission('marketplace_couriers.manage');
  h     public.marketplace_cash_handovers;
begin
  if p_received is null then
    raise exception 'mp:invalid_payload' using errcode = '22023';
  end if;
  select * into h from public.marketplace_cash_handovers where id = p_handover_id for update;
  if not found or h.state <> 'said' then
    raise exception 'mp:invalid_transition' using errcode = '23514';
  end if;
  if h.courier_user_id = v_uid then
    raise exception 'mp:own_cash' using errcode = '42501';                -- nobody confirms cash they carried themselves
  end if;
  update public.marketplace_cash_handovers set state = case when p_received then 'confirmed' else 'refused' end, decided_by = v_uid, decided_at = now() where id = h.id;
  if p_received then
    perform app.marketplace_money_post('cash_handover', null, 'handover:' || h.id, jsonb_build_array(
      jsonb_build_object('account', 'platform_cash', 'amount', h.amount_egp),
      jsonb_build_object('account', 'courier_cash', 'courier', h.courier_user_id, 'amount', -h.amount_egp)), v_uid, null);
  end if;
  perform app.notify_from_template(h.courier_user_id, null, case when p_received then 'marketplace.courier.cash_confirmed' else 'marketplace.courier.cash_refused' end,
    'marketplace_courier', h.courier_user_id, '/courier', '{}'::jsonb,
    jsonb_build_object('amount', app.marketplace_money(h.amount_egp, true)), jsonb_build_object('amount', app.marketplace_money(h.amount_egp, false)));
end;
$$;

create function public.admin_marketplace_order_code_new(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.marketplace_orders;
begin
  perform app.marketplace_assert_admin_permission('marketplace_couriers.manage');
  select * into o from public.marketplace_orders where id = p_order_id for update;
  if not found or o.status <> (case when o.fulfilment = 'pickup' then 'ready' else 'shipped' end)
     or not exists (select 1 from public.marketplace_order_handovers h where h.order_id = o.id) then
    raise exception 'mp:invalid_transition' using errcode = '23514';
  end if;
  perform app.marketplace_handover_code_new(o.id);
  perform app.marketplace_order_notify(o.id, 'new_code');
end;
$$;
comment on function public.admin_marketplace_order_code_new(uuid) is 'Replaces the delivery code of an order. The admin never sees it; the buyer is told to look at the order page.';

-- ---------------------------------------------------------------------------
-- 9. Grants
-- ---------------------------------------------------------------------------
revoke all on function app.marketplace_is_courier(uuid), app.marketplace_courier_notify(uuid, uuid, text), app.marketplace_handover_code_new(uuid),
  app.marketplace_delivery_follow(public.marketplace_orders, text, text, uuid), app.marketplace_order_hand_over(uuid, text, text, uuid),
  app.marketplace_order_not_delivered(uuid, text, text, uuid), app.marketplace_order_actions_central(public.marketplace_orders, text),
  app.marketplace_order_handover_json(uuid, text), app.marketplace_seller_hand_over(uuid, text, jsonb, uuid),
  app.marketplace_trip_json(uuid, uuid, boolean), app.marketplace_job_assign(text, uuid, uuid, uuid, uuid),
  public.marketplace_courier_board(), public.marketplace_courier_step(uuid, text, text), public.marketplace_courier_cash_handed(),
  public.admin_marketplace_couriers(), public.admin_marketplace_trip_assign(uuid, uuid, uuid), public.admin_marketplace_courier_set(uuid, text, text, boolean),
  public.admin_marketplace_cash_review(uuid, boolean), public.admin_marketplace_order_code_new(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.marketplace_courier_board(), public.marketplace_courier_step(uuid, text, text), public.marketplace_courier_cash_handed(),
  public.admin_marketplace_couriers(), public.admin_marketplace_trip_assign(uuid, uuid, uuid), public.admin_marketplace_courier_set(uuid, text, text, boolean),
  public.admin_marketplace_cash_review(uuid, boolean), public.admin_marketplace_order_code_new(uuid) to authenticated;
