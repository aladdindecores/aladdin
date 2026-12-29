-- The buyer pays Aladdin (ADR-0046, stage 3): Aladdin's InstaPay account, an order that waits for its payment to be confirmed,
-- and the admin review of receipts.
--
-- WHAT
--   1. Payment settings: two optional keys, instapay_address and instapay_account_name.
--   2. marketplace_orders.payment_terms_version: the settings version an order was placed with. NOT NULL MEANS "PAID TO ALADDIN".
--      marketplace_orders.payment_confirmed_at: when that payment was confirmed. New order status awaiting_payment, before new.
--   3. app.marketplace_payment_confirm: the ONE way a payment is confirmed. The receipt review calls it; a card webhook will.
--   4. The admin review, and the record of money Aladdin sends back for a cancelled order. Two new permissions.
--   5. The showroom neither sees nor hears about such an order before its payment is confirmed, and never sees its receipts.
--
-- AN ORDER FOLLOWS ITS OWN TERMS. The switch marketplace_platform_settings.central_payment_enabled decides only what checkout offers;
-- everything after that asks the order. WHILE THE SWITCH IS OFF every answer is the one of today.
-- Existing functions are patched as text; a patch that does not find its text the expected number of times stops the migration.

create or replace function pg_temp.patch_payment_order(p_fn regprocedure, p_old text, p_new text, p_times integer default 1)
returns void language plpgsql as $f$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
begin
  if (length(v_def) - length(replace(v_def, p_old, ''))) <> length(p_old) * p_times then
    raise exception 'patch of %: expected % match(es) of "%"', p_fn, p_times, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$f$;
-- two places that are only valid SQL together
create or replace function pg_temp.patch_payment_order_both(p_fn regprocedure, p_old1 text, p_new1 text, p_old2 text, p_new2 text)
returns void language plpgsql as $f$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
begin
  if length(v_def) - length(replace(v_def, p_old1, '')) <> length(p_old1) or length(v_def) - length(replace(v_def, p_old2, '')) <> length(p_old2) then
    raise exception 'patch of %: expected exactly one match of "%" and of "%"', p_fn, left(p_old1, 80), left(p_old2, 80);
  end if;
  execute replace(replace(v_def, p_old1, p_new1), p_old2, p_new2);
end;
$f$;

-- ---------------------------------------------------------------------------
-- 1. Settings: Aladdin's InstaPay account (mirrored in frontend/src/lib/marketplace/payment-settings.ts)
-- ---------------------------------------------------------------------------
-- Optional keys: the saved versions do not have them, and "not written yet" is a real state (InstaPay is then not offered).
select pg_temp.patch_payment_order('app.marketplace_payment_settings_check(jsonb)',
  E'    "damage_bearer":      {"in": ["carrier", "seller", "aladdin"]}\n',
  E'    "damage_bearer":      {"in": ["carrier", "seller", "aladdin"]},\n'
  || E'    "instapay_address":      {"text": [3, 100]},\n    "instapay_account_name": {"text": [2, 100]}\n');
select pg_temp.patch_payment_order('app.marketplace_payment_settings_check(jsonb)',
  E'    elsif v_rule ? ''in'' then\n',
  E'    elsif v_rule ? ''text'' then\n'
  || E'      v_ok := v_value is null or coalesce(jsonb_typeof(v_value) = ''string'' and (v_value #>> ''{}'') !~ ''[[:cntrl:]]''\n'
  || E'              and (v_value #>> ''{}'') = btrim(v_value #>> ''{}'') and (v_value #>> ''{}'' = ''''\n'
  || E'                or char_length(v_value #>> ''{}'') between (v_rule -> ''text'' ->> 0)::integer and (v_rule -> ''text'' ->> 1)::integer), false);\n'
  || E'    elsif v_rule ? ''in'' then\n');
select pg_temp.patch_payment_order('app.marketplace_payment_settings_check(jsonb)',
  E'  end loop;\nend;',
  E'  end loop;\n  -- the buyer checks the name before sending: one without the other is not an account\n'
  || E'  if (coalesce(p ->> ''instapay_address'', '''') = '''') <> (coalesce(p ->> ''instapay_account_name'', '''') = '''') then\n'
  || E'    raise exception ''invalid payment settings: %'', case when coalesce(p ->> ''instapay_address'', '''') = '''' then ''instapay_address'' else ''instapay_account_name'' end\n'
  || E'      using errcode = ''22023'';\n  end if;\nend;');

create function app.marketplace_pickup_offered()
returns boolean language sql stable security definer set search_path = '' as $$
  select not app.marketplace_central_payment_on()
      or coalesce((select (c.settings ->> 'pickup_enabled')::boolean from app.marketplace_payment_settings_current() c), false);
$$;
comment on function app.marketplace_pickup_offered() is 'Whether showrooms may hand orders over themselves: always, unless buyers pay Aladdin and the setting is off.';

-- ---------------------------------------------------------------------------
-- 2. Orders
-- ---------------------------------------------------------------------------
alter table public.marketplace_orders
  add column payment_terms_version integer references public.marketplace_payment_settings_versions (version) on delete restrict,
  add column payment_confirmed_at timestamptz;
comment on column public.marketplace_orders.payment_terms_version is
  'The payment settings version this order was placed with. Not null: the buyer pays Aladdin. Null: the buyer pays the showroom. Never changed afterwards, whatever the switch says.';
comment on column public.marketplace_orders.payment_confirmed_at is
  'When the InstaPay (later card) payment to Aladdin was confirmed. Until then the showroom does not see the order. Written by app.marketplace_order_apply only.';

alter table public.marketplace_orders
  drop constraint ck_mp_orders_status,
  drop constraint ck_mp_orders_stock_v2,
  add constraint ck_mp_orders_status check (status in ('awaiting_payment', 'new', 'preparing', 'ready', 'shipped', 'delivered', 'cancelled',
    'delivery_failed', 'returned', 'pending_confirmation', 'confirmed', 'processing', 'ready_for_pickup')),
  add constraint ck_mp_orders_stock_v2 check (source <> 'v2'
    or (status in ('awaiting_payment', 'new', 'preparing') and stock_state = 'pending')
    or (status in ('ready', 'shipped', 'delivered', 'delivery_failed') and stock_state = 'deducted')
    or (status = 'cancelled' and stock_state in ('released', 'restocked'))
    or (status = 'returned' and stock_state = 'restocked')),
  add constraint ck_mp_orders_awaiting check (status <> 'awaiting_payment'
    or (payment_terms_version is not null and payment_method <> 'cod' and payment_confirmed_at is null)),
  add constraint ck_mp_orders_confirmed check (payment_confirmed_at is null or payment_terms_version is not null);

create index ix_marketplace_orders_central_open on public.marketplace_orders (placed_at)
  where payment_terms_version is not null and (status = 'awaiting_payment' or payment_status = 'refund_due');

create function app.marketplace_order_hidden_from_seller(p_order public.marketplace_orders)
returns boolean language sql immutable set search_path = '' as $$
  select p_order.payment_terms_version is not null and p_order.payment_method <> 'cod' and p_order.payment_confirmed_at is null;
$$;
comment on function app.marketplace_order_hidden_from_seller(public.marketplace_orders) is
  'An order paid to Aladdin whose payment was not confirmed: waiting, or cancelled before it was confirmed. The showroom never learns of it.';

create function app.marketplace_seller_sees_order(p_order_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.marketplace_orders o
                  where o.id = p_order_id and app.marketplace_can_manage_orders(o.seller_organization_id)
                    and not app.marketplace_order_hidden_from_seller(o));
$$;
comment on function app.marketplace_seller_sees_order(uuid) is 'The caller manages the orders of this order''s showroom, and the order may be shown to it.';

-- ---------------------------------------------------------------------------
-- 3. Permissions and notification texts
-- ---------------------------------------------------------------------------
insert into public.admin_permissions (key, resource, action, description, sort_order) values
  ('marketplace_receipts.review', 'marketplace_receipts', 'review',
   'Check the InstaPay receipts of Marketplace orders and confirm that the money arrived (Administrator and higher).', 123),
  ('marketplace_payouts.manage', 'marketplace_payouts', 'manage',
   'Send Marketplace money back to buyers and on to showrooms, and record it (Super Admin only).', 124)
on conflict (key) do nothing;
insert into public.admin_role_permissions (role_id, permission_key, is_locked)
select r.id, p.key, true
  from (values ('super_admin', 'marketplace_receipts.review'), ('administrator', 'marketplace_receipts.review'), ('super_admin', 'marketplace_payouts.manage')) as p(role, key)
  join public.admin_roles r on r.key = p.role
on conflict (role_id, permission_key) do nothing;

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
  array['marketplace.order.receipt_review', 'marketplace.order.payment_confirmed', 'marketplace.order.payment_not_received',
        'marketplace.order.refund_due', 'marketplace.order.refund_paid', 'marketplace.order.refund_not_found']);
insert into public.notification_templates
  (key, event_type, variables, default_title_ar, default_body_ar, default_title_en, default_body_en) values
  ('marketplace.order.receipt_review', 'marketplace.order.receipt_review', array['order_number', 'buyer_name', 'amount'],
   'إيصال ينتظر المراجعة', 'رفع {buyer_name} إيصال تحويل بقيمة {amount} للطلب {order_number}. تأكد أن المبلغ وصل إلى حساب علاء الدين.',
   'A receipt is waiting for review', '{buyer_name} uploaded a transfer receipt of {amount} for order {order_number}. Check that the money reached Aladdin''s account.'),
  ('marketplace.order.payment_confirmed', 'marketplace.order.payment_confirmed', array['order_number', 'showroom_name', 'amount'],
   'وصل تحويلك', 'تأكدنا من وصول {amount} للطلب {order_number}. سيبدأ {showroom_name} التجهيز.',
   'Your transfer arrived', 'We confirmed that {amount} arrived for order {order_number}. {showroom_name} will start preparing it.'),
  ('marketplace.order.payment_not_received', 'marketplace.order.payment_not_received', array['order_number', 'amount'],
   'لم يصلنا التحويل', 'لم يصلنا تحويل {amount} للطلب {order_number}. تأكد من التحويل في تطبيق إنستاباي، ثم ارفع صورة إيصال جديد خلال 48 ساعة.',
   'Your transfer did not arrive', 'We did not receive {amount} for order {order_number}. Check the transfer in the InstaPay app, then upload a new receipt within 48 hours.'),
  ('marketplace.order.refund_due', 'marketplace.order.refund_due', array['order_number', 'buyer_name', 'amount'],
   'مبلغ يرجع لزبون', 'أُلغي الطلب {order_number} وللزبون {buyer_name} مبلغ {amount}. راجعه في صفحة الإيصالات.',
   'Money to send back', 'Order {order_number} was cancelled and {buyer_name} is owed {amount}. Open it on the receipts page.'),
  ('marketplace.order.refund_paid', 'marketplace.order.refund_paid', array['order_number', 'amount', 'message'],
   'رددنا لك المبلغ', 'حوّلنا إليك {amount} عن الطلب الملغي {order_number}. رقم التحويل: {message}',
   'We sent your money back', 'We transferred {amount} to you for the cancelled order {order_number}. Transfer reference: {message}'),
  ('marketplace.order.refund_not_found', 'marketplace.order.refund_not_found', array['order_number', 'amount'],
   'لم نجد تحويلك', 'راجعنا الطلب الملغي {order_number} ولم نجد تحويل {amount} في حسابنا. إذا كنت حوّلته، تواصل معنا ومعك رقم العملية.',
   'We could not find your transfer', 'We checked the cancelled order {order_number} and did not find a transfer of {amount} in our account. If you sent it, contact us with the transaction number.')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 4. Checkout
-- ---------------------------------------------------------------------------
select pg_temp.patch_payment_order('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)', E'  v_calc     jsonb;\n',
  E'  v_calc     jsonb;\n  v_central  boolean := app.marketplace_central_payment_on();\n  v_ps       public.marketplace_payment_settings_versions;\n');
select pg_temp.patch_payment_order('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  'where l.organization_id = v_seller and l.is_active and l.supports_pickup);',
  'where l.organization_id = v_seller and l.is_active and l.supports_pickup and app.marketplace_pickup_offered());');
select pg_temp.patch_payment_order('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  E'  select * into s from public.marketplace_seller_payment_settings where seller_organization_id = v_seller;\n',
  E'  if v_central then\n'
  || E'    -- Aladdin''s own account and rules; what the showroom wrote is not read. Pickup is paid by InstaPay, in full, beforehand.\n'
  || E'    select * into v_ps from app.marketplace_payment_settings_current();\n'
  || E'    s.instapay_address := nullif(v_ps.settings ->> ''instapay_address'', '''');\n'
  || E'    s.instapay_account_name := nullif(v_ps.settings ->> ''instapay_account_name'', '''');\n'
  || E'    s.cod_enabled := p_fulfilment = ''delivery'';\n'
  || E'    s.instapay_full_enabled := s.instapay_address is not null;\n'
  || E'    s.instapay_enabled := s.instapay_address is not null and p_fulfilment = ''delivery'' and (v_ps.settings ->> ''deposit_enabled'')::boolean;\n'
  || E'    s.instapay_deposit_percent := (v_ps.settings ->> ''deposit_percent'')::integer;\n'
  || E'  else\n'
  || E'    select * into s from public.marketplace_seller_payment_settings where seller_organization_id = v_seller;\n'
  || E'  end if;\n');
-- Aladdin's deposit is a share of the products; the delivery fee is part of what is left
select pg_temp.patch_payment_order('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  'else round(v_total * coalesce(s.instapay_deposit_percent, 0) / 100.0, 2) end;',
  'else round(case when v_central then v_subtotal else v_total end * coalesce(s.instapay_deposit_percent, 0) / 100.0, 2) end;');
select pg_temp.patch_payment_order('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  E'''account_name'', s.instapay_account_name) end),\n',
  E'''account_name'', s.instapay_account_name) end)\n'
  || E'      || case when v_central then jsonb_build_object(''payee'', ''aladdin'') else ''{}''::jsonb end,\n');
select pg_temp.patch_payment_order('app.marketplace_checkout_quote(uuid, jsonb, text, uuid, text, text)',
  E'''recipient_phone'', v_recip_phone, ''lines'', v_internal)\n',
  E'''recipient_phone'', v_recip_phone, ''lines'', v_internal)\n'
  || E'      || case when v_central then jsonb_build_object(''terms_version'', v_ps.version) else ''{}''::jsonb end\n');

-- settings saved while the buyer is on the page: the buyer sees the new account or percent and confirms again
select pg_temp.patch_payment_order_both('app.marketplace_checkout_quote_hash(jsonb)', 'convert_to(jsonb_build_object(', 'convert_to((jsonb_build_object(',
  E'''address'', p_quote -> ''_internal'' -> ''address_id'')::text',
  E'''address'', p_quote -> ''_internal'' -> ''address_id'')\n'
  || E'    || case when p_quote -> ''_internal'' ? ''terms_version'' then jsonb_build_object(''terms'', p_quote -> ''_internal'' -> ''terms_version'') else ''{}''::jsonb end)::text');

-- the order stores the percent and the account of the quote the buyer agreed to, whoever they belong to
select pg_temp.patch_payment_order_both('public.marketplace_checkout_confirm(uuid, text, text, text)', E'  st        public.marketplace_seller_payment_settings;\n', E'  v_terms   integer;\n',
  E'  select * into st from public.marketplace_seller_payment_settings where seller_organization_id = s.seller_organization_id;\n',
  E'  v_terms := (q -> ''_internal'' ->> ''terms_version'')::integer;\n');
select pg_temp.patch_payment_order('public.marketplace_checkout_confirm(uuid, text, text, text)', 'then st.instapay_deposit_percent end;',
  'then (q #>> ''{payment,methods_enabled,instapay_deposit,deposit_percent}'')::integer end;');
select pg_temp.patch_payment_order('public.marketplace_checkout_confirm(uuid, text, text, text)',
  'case when v_method <> ''cod'' then st.instapay_address end, case when v_method <> ''cod'' then st.instapay_account_name end,',
  'q #>> ''{payment,instapay,address}'', q #>> ''{payment,instapay,account_name}'',');
select pg_temp.patch_payment_order('public.marketplace_checkout_confirm(uuid, text, text, text)', 'stock_state, source, delivery_basis)', 'stock_state, source, delivery_basis, payment_terms_version)');
select pg_temp.patch_payment_order('public.marketplace_checkout_confirm(uuid, text, text, text)', 'q -> ''_internal'' -> ''delivery_basis'')', 'q -> ''_internal'' -> ''delivery_basis'', v_terms)');
select pg_temp.patch_payment_order('public.marketplace_checkout_confirm(uuid, text, text, text)',
  's.seller_organization_id, ''new'', v_method,',
  's.seller_organization_id, case when v_terms is not null and v_method <> ''cod'' then ''awaiting_payment'' else ''new'' end, v_method,');
-- the showroom's 72 hours start when the showroom gets the order
select pg_temp.patch_payment_order('public.marketplace_checkout_confirm(uuid, text, text, text)',
  E'  perform app.marketplace_timer_open(''order'', o.id, ''order_seller_start'', o.placed_at);\n',
  E'  if o.status = ''new'' then\n    perform app.marketplace_timer_open(''order'', o.id, ''order_seller_start'', o.placed_at);\n  end if;\n');

-- what a showroom still has to fill in: payment is Aladdin's part, and pickup counts only while it is offered
select pg_temp.patch_payment_order('app.marketplace_seller_commerce_missing(uuid)',
  'case when not exists (select 1 from public.marketplace_seller_payment_settings ps',
  'case when not app.marketplace_central_payment_on() and not exists (select 1 from public.marketplace_seller_payment_settings ps');
select pg_temp.patch_payment_order('app.marketplace_seller_commerce_missing(uuid)', 'and l.is_active and l.supports_pickup)', 'and l.is_active and l.supports_pickup and app.marketplace_pickup_offered())');
select pg_temp.patch_payment_order('app.marketplace_delivery_calc(uuid, text, text, jsonb, numeric, boolean)', 'and l.is_active and l.supports_pickup);', 'and l.is_active and l.supports_pickup and app.marketplace_pickup_offered());');
select pg_temp.patch_payment_order('public.marketplace_public_cart(jsonb, text, text)', 'and l.is_active and l.supports_pickup),', 'and l.is_active and l.supports_pickup and app.marketplace_pickup_offered()),');
select pg_temp.patch_payment_order_both('public.marketplace_public_cart(jsonb, text, text)', E'               ''payment_methods'', jsonb_build_object(\n',
  E'               ''payment_methods'', case when app.marketplace_central_payment_on() then (\n'
  || E'                 select jsonb_build_object(''cod'', true, ''instapay'', case when coalesce(k.settings ->> ''instapay_address'', '''') <> '''' and (k.settings ->> ''deposit_enabled'')::boolean\n'
  || E'                   then jsonb_build_object(''deposit_percent'', k.settings -> ''deposit_percent'') end)\n'
  || E'                 from app.marketplace_payment_settings_current() k) else jsonb_build_object(\n',
  'then jsonb_build_object(''deposit_percent'', ps.instapay_deposit_percent) end),', 'then jsonb_build_object(''deposit_percent'', ps.instapay_deposit_percent) end) end,');

-- ---------------------------------------------------------------------------
-- 5. The state machine
-- ---------------------------------------------------------------------------
select pg_temp.patch_payment_order('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)', E'    when ''cancel_by_buyer'', ''cancel_by_seller'',',
  E'    -- Orders paid to Aladdin. Call confirm_payment only through app.marketplace_payment_confirm: it also writes the ledger.\n'
  || E'    when ''confirm_payment'' then\n'
  || E'      if o.status <> ''awaiting_payment'' then raise exception ''mp:invalid_transition'' using errcode = ''23514''; end if;\n'
  || E'      v_status := ''new''; v_event := ''payment_confirmed''; v_notify := ''placed'';\n'
  || E'      v_pay := case when o.payment_method = ''instapay_deposit'' then ''receipt_accepted'' else ''collected'' end;\n\n'
  || E'    when ''reject_payment'' then\n'
  || E'      if o.status <> ''awaiting_payment'' or o.payment_status <> ''receipt_submitted'' then\n'
  || E'        raise exception ''mp:invalid_transition'' using errcode = ''23514'';\n      end if;\n'
  || E'      v_pay := ''receipt_disputed''; v_event := ''receipt_disputed''; v_notify := ''payment_not_received'';\n\n'
  || E'    when ''cancel_by_buyer'', ''cancel_by_seller'',');
select pg_temp.patch_payment_order('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)',
  E'and o.status in (''preparing'', ''ready'')\n         and o.payment_status = ''receipt_disputed'' then',
  E'and o.status in (''awaiting_payment'', ''preparing'', ''ready'')\n         and o.payment_status = ''receipt_disputed'' then');
select pg_temp.patch_payment_order('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)', '(p_action = ''cancel_by_buyer'' and o.status = ''new'')', '(p_action = ''cancel_by_buyer'' and o.status in (''awaiting_payment'', ''new''))');
select pg_temp.patch_payment_order('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)', '(p_action = ''cancel_timeout_receipt'' and o.status in (''preparing'', ''ready'')', '(p_action = ''cancel_timeout_receipt'' and o.status in (''awaiting_payment'', ''preparing'', ''ready'')');
select pg_temp.patch_payment_order('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)', E'    preparing_at = case when v_status',
  E'    payment_confirmed_at = case when p_action = ''confirm_payment'' then now() else payment_confirmed_at end,\n    preparing_at = case when v_status');
select pg_temp.patch_payment_order('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)', 'if p_action = ''flag_receipt_not_received'' then perform', 'if p_action in (''flag_receipt_not_received'', ''reject_payment'') then perform');
select pg_temp.patch_payment_order('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)', 'if p_action in (''accept_receipt'', ''resubmit_receipt'') then perform', 'if p_action in (''accept_receipt'', ''resubmit_receipt'', ''confirm_payment'') then perform');
select pg_temp.patch_payment_order('app.marketplace_order_apply(uuid, text, text, uuid, jsonb)', E'  return app.marketplace_order_document_v2(o.id, v_for);\nend;',
  E'  if p_action = ''confirm_payment'' then\n'
  || E'    perform app.marketplace_timer_open(''order'', o.id, ''order_seller_start'', now());\n'
  || E'    perform app.marketplace_order_notify(o.id, ''payment_confirmed'');\n'
  || E'  elsif o.payment_terms_version is not null and v_status = ''cancelled'' and v_pay = ''refund_due'' then\n'
  || E'    perform app.marketplace_order_notify(o.id, ''refund_due'');\n  end if;\n'
  || E'  return app.marketplace_order_document_v2(o.id, v_for);\nend;');

-- who hears what: Aladdin's staff about money, the showroom only about orders it can see
select pg_temp.patch_payment_order('app.marketplace_notify_order_managers(uuid, text, jsonb, jsonb, jsonb)', E'  select * into o from public.marketplace_orders where id = p_order;\n',
  E'  select * into o from public.marketplace_orders where id = p_order;\n  if app.marketplace_order_hidden_from_seller(o) then\n    return;\n  end if;\n');
select pg_temp.patch_payment_order('app.marketplace_order_notify(uuid, text, jsonb)', E'  v_en jsonb;\nbegin\n',
  E'  v_en jsonb;\nbegin\n  select * into o from public.marketplace_orders where id = p_order;\n'
  || E'  if p_event = ''refund_due'' or (p_event in (''placed'', ''receipt_resubmitted'') and app.marketplace_order_hidden_from_seller(o)) then\n'
  || E'    perform app.marketplace_notify_admins(case p_event when ''refund_due'' then ''marketplace_payouts.manage'' else ''marketplace_receipts.review'' end,\n'
  || E'      case p_event when ''refund_due'' then v_key else ''marketplace.order.receipt_review'' end, ''marketplace_order'', o.id,\n'
  || E'      ''/admin/marketplace/receipts'',\n'
  || E'      jsonb_build_object(''order_number'', o.order_number, ''buyer_name'', o.buyer_name,\n'
  || E'        ''vars_ar'', jsonb_build_object(''amount'', app.marketplace_money(o.paid_now_egp, true)),\n'
  || E'        ''vars_en'', jsonb_build_object(''amount'', app.marketplace_money(o.paid_now_egp, false))));\n    return;\n  end if;\n');
select pg_temp.patch_payment_order('app.marketplace_order_notify(uuid, text, jsonb)', E'''total'', app.marketplace_money(o.total_egp, true),', E'''total'', app.marketplace_money(o.total_egp, true), ''amount'', app.marketplace_money(o.paid_now_egp, true),');
select pg_temp.patch_payment_order('app.marketplace_order_notify(uuid, text, jsonb)', E'''total'', app.marketplace_money(o.total_egp, false),', E'''total'', app.marketplace_money(o.total_egp, false), ''amount'', app.marketplace_money(o.paid_now_egp, false),');
-- "follow up with both sides" is for orders paid to the showroom
select pg_temp.patch_payment_order('app.marketplace_unchecked_receipt_cancelled()', E'\nbegin\n',
  E'\nbegin\n  if exists (select 1 from public.marketplace_orders x where x.id = new.order_id and x.payment_terms_version is not null) then\n    return null;\n  end if;\n');

select pg_temp.patch_payment_order('app.marketplace_timer_handle(public.marketplace_timers, timestamptz)',
  'v_active := o.source = ''v2'' and o.status in (''preparing'', ''ready'')', 'v_active := o.source = ''v2'' and o.status in (''awaiting_payment'', ''preparing'', ''ready'')');

-- ---------------------------------------------------------------------------
-- 6. What each side sees and may press
-- ---------------------------------------------------------------------------
select pg_temp.patch_payment_order('app.marketplace_order_actions(uuid, text)', 'if o.status = ''new'' then v_out := array_append(v_out, ''cancel''); end if;', 'if o.status in (''awaiting_payment'', ''new'') then v_out := array_append(v_out, ''cancel''); end if;');
select pg_temp.patch_payment_order('app.marketplace_order_actions(uuid, text)', 'if v_ip and v_dispute and o.status in (''preparing'', ''ready'')', 'if v_ip and v_dispute and o.status in (''awaiting_payment'', ''preparing'', ''ready'')');
-- money paid to Aladdin comes back from Aladdin: neither the showroom's refund nor the complaint between the two sides applies
select pg_temp.patch_payment_order('app.marketplace_order_extra_actions(uuid, text)', 'o.source = ''v2''', 'o.source = ''v2'' and o.payment_terms_version is null');
select pg_temp.patch_payment_order('app.marketplace_order_extra_actions_base(uuid, text)', 'o.source = ''v2''', 'o.source = ''v2'' and o.payment_terms_version is null', 2);
select pg_temp.patch_payment_order('public.marketplace_payment_complaint_file(uuid, text, text)', E'  if o.source <> ''v2'' then raise exception ''mp:legacy_order'' using errcode = ''23514''; end if;\n',
  E'  if o.source <> ''v2'' then raise exception ''mp:legacy_order'' using errcode = ''23514''; end if;\n'
  || E'  if o.payment_terms_version is not null then raise exception ''mp:complaint_not_allowed'' using errcode = ''23514''; end if;\n');
select pg_temp.patch_payment_order('public.marketplace_seller_cancel_refund_record(uuid, text)', 'if o.status <> ''cancelled'' or o.payment_status <> ''refund_due'' then', 'if o.status <> ''cancelled'' or o.payment_status <> ''refund_due'' or o.payment_terms_version is not null then');
select pg_temp.patch_payment_order('public.marketplace_buyer_receipt_resubmit_request_upload(uuid, text)', 'o.status not in (''preparing'', ''ready'')', 'o.status not in (''awaiting_payment'', ''preparing'', ''ready'')');
select pg_temp.patch_payment_order('public.marketplace_buyer_orders_v2(text, text, text, integer, integer)', 'when ''active'' then array[''new'',', 'when ''active'' then array[''awaiting_payment'', ''new'',');
select pg_temp.patch_payment_order('app.marketplace_order_summary(public.marketplace_orders, text)', 'else p_order.source = ''v2'' and p_order.status in (''preparing'', ''ready'')', 'else p_order.source = ''v2'' and p_order.status in (''awaiting_payment'', ''preparing'', ''ready'')');

select pg_temp.patch_payment_order('public.marketplace_seller_order_get(uuid)', 'app.marketplace_can_manage_orders(v_org)', 'app.marketplace_seller_sees_order(p_order_id)');
select pg_temp.patch_payment_order('public.marketplace_seller_order_get_v2(uuid)', 'app.marketplace_can_manage_orders(v_org)', 'app.marketplace_seller_sees_order(p_order_id)');
select pg_temp.patch_payment_order(f.fn::regprocedure, 'app.marketplace_can_manage_orders(o.seller_organization_id)', 'app.marketplace_seller_sees_order(o.id)')
  from unnest(array['public.marketplace_seller_order_action(uuid, text, jsonb)', 'public.marketplace_seller_order_transition(uuid, text, text)',
    'public.marketplace_seller_proof_review(uuid, boolean, text)', 'public.marketplace_seller_cancel_refund_record(uuid, text)',
    'public.marketplace_seller_order_shipment_update(uuid, text, text)', 'public.marketplace_order_invoice_get(uuid)',
    'public.marketplace_order_waybill_get(uuid)', 'public.marketplace_payment_complaint_file(uuid, text, text)']) as f(fn);
select pg_temp.patch_payment_order('public.marketplace_seller_orders_page(uuid, text, integer, integer)', 'o.seller_organization_id = p_organization_id', 'o.seller_organization_id = p_organization_id and not app.marketplace_order_hidden_from_seller(o)', 4);
select pg_temp.patch_payment_order('public.marketplace_seller_orders_page_v2(uuid, text, text, date, date, integer, integer)', 'o.seller_organization_id = p_organization_id', 'o.seller_organization_id = p_organization_id and not app.marketplace_order_hidden_from_seller(o)', 4);

-- the showroom's copy of an order paid to Aladdin: no account, no receipt, nothing about them in the history
select pg_temp.patch_payment_order('app.marketplace_order_document_v2(uuid, text)', E'''viewer'', p_for, ''source'', o.source,\n', E'''viewer'', p_for, ''source'', o.source,\n    ''payee'', case when o.payment_terms_version is null then ''showroom'' else ''aladdin'' end,\n');
select pg_temp.patch_payment_order('app.marketplace_order_document_v2(uuid, text)', '''instapay'', case when o.instapay_address is not null', '''instapay'', case when o.instapay_address is not null and not (p_for = ''seller'' and o.payment_terms_version is not null)');
select pg_temp.patch_payment_order('app.marketplace_order_document_v2(uuid, text)', 'where pr.order_id = o.id and pr.upload_state = ''confirmed'')', 'where pr.order_id = o.id and pr.upload_state = ''confirmed'' and not (p_for = ''seller'' and o.payment_terms_version is not null))');
select pg_temp.patch_payment_order('app.marketplace_order_document_v2(uuid, text)', 'where e.order_id = o.id and (v_seller or',
  E'where e.order_id = o.id\n        and not (p_for = ''seller'' and o.payment_terms_version is not null and e.action in (''receipt_disputed'', ''receipt_resubmitted'', ''reminder_receipt_resubmit'', ''aladdin_refund_sent''))\n        and (v_seller or');
select pg_temp.patch_payment_order('app.marketplace_order_document(uuid, text)', '''instapay_address'', o.instapay_address, ''instapay_account_name'', o.instapay_account_name,',
  '''instapay_address'', case when p_for = ''buyer'' or o.payment_terms_version is null then o.instapay_address end, ''instapay_account_name'', case when p_for = ''buyer'' or o.payment_terms_version is null then o.instapay_account_name end,');
select pg_temp.patch_payment_order('app.marketplace_order_document(uuid, text)', 'where pr.order_id = o.id and pr.upload_state = ''confirmed'')', 'where pr.order_id = o.id and pr.upload_state = ''confirmed'' and (p_for = ''buyer'' or o.payment_terms_version is null))');

create function app.marketplace_receipt_admin_can_read(p_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select (app.has_admin_permission('marketplace_receipts.review') or app.has_admin_permission('marketplace_payouts.manage'))
     and exists (select 1 from public.marketplace_payment_proofs pr join public.marketplace_orders o on o.id = pr.order_id
                  where pr.object_key = p_key and pr.upload_state = 'confirmed' and o.payment_terms_version is not null);
$$;
comment on function app.marketplace_receipt_admin_can_read(text) is 'A receipt of an order paid to Aladdin: the staff who review receipts or send money back.';
select pg_temp.patch_payment_order('app.marketplace_media_can_read(text)', 'or (o.id is not null and app.marketplace_can_manage_orders(o.seller_organization_id)', 'or (o.id is not null and o.payment_terms_version is null and app.marketplace_can_manage_orders(o.seller_organization_id)');
select pg_temp.patch_payment_order('app.marketplace_media_can_read(text)', 'or app.marketplace_complaint_admin_can_read(p_key)', E'or app.marketplace_complaint_admin_can_read(p_key)\n  or app.marketplace_receipt_admin_can_read(p_key)');

-- ---------------------------------------------------------------------------
-- 7. Confirming a payment, reviewing a receipt, sending money back
-- ---------------------------------------------------------------------------
create function app.marketplace_payment_ledger_in(p_order public.marketplace_orders, p_actor uuid, p_note text)
returns uuid language sql security definer set search_path = '' as $$
  select app.marketplace_ledger_post(k.kind, p_order.id, k.kind || ':' || p_order.id, jsonb_build_array(
           jsonb_build_object('account', 'platform_cash', 'amount', p_order.paid_now_egp),
           jsonb_build_object('account', 'buyer_held', 'amount', -p_order.paid_now_egp)), p_actor, p_note)
    from (select case when p_order.payment_method = 'instapay_deposit' then 'deposit' else 'collect' end as kind) k;
$$;
comment on function app.marketplace_payment_ledger_in(public.marketplace_orders, uuid, text) is
  'The buyer''s money reached Aladdin: collect:<order> for the whole amount, deposit:<order> for a deposit, so the cash collected later has its own key.';

create function app.marketplace_payment_confirm(p_order_id uuid, p_amount_egp numeric, p_source text, p_reference text, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.marketplace_orders;
begin
  if coalesce(p_source, '') !~ '^[a-z][a-z_]{2,29}$' or char_length(btrim(coalesce(p_reference, ''))) not between 1 and 200 then
    raise exception 'mp:invalid_payload' using errcode = '22023';
  end if;
  select * into o from public.marketplace_orders where id = p_order_id for update;
  if not found then
    raise exception 'mp:not_found' using errcode = '42501';
  end if;
  if o.payment_terms_version is null or o.payment_method = 'cod' then
    raise exception 'mp:invalid_transition' using errcode = '23514';
  end if;
  if p_amount_egp is distinct from o.paid_now_egp then
    raise exception 'mp:payment_amount_mismatch' using errcode = '23514';
  end if;
  if o.payment_confirmed_at is not null then
    return jsonb_build_object('order_id', o.id, 'replayed', true);
  end if;
  perform app.marketplace_order_apply(o.id, 'confirm_payment', case when p_actor is null then 'system' else 'admin' end, p_actor, '{}'::jsonb);
  perform app.marketplace_payment_ledger_in(o, p_actor, p_source || ':' || btrim(p_reference));
  return jsonb_build_object('order_id', o.id, 'replayed', false);
end;
$$;
comment on function app.marketplace_payment_confirm(uuid, numeric, text, text, uuid) is
  'The one way a payment to Aladdin is confirmed: exact amount, awaiting_payment to new, one ledger entry, the showroom''s clock. Repeating it changes nothing. p_actor null: the system (a card webhook). A cancelled order raises mp:invalid_transition: the money must go back.';

create function public.admin_marketplace_receipt_review(p_order_id uuid, p_proof_id uuid, p_received boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.marketplace_assert_admin_permission('marketplace_receipts.review');
  o     public.marketplace_orders;
  pr    public.marketplace_payment_proofs;
begin
  if p_received is null then
    raise exception 'mp:invalid_payload' using errcode = '22023';
  end if;
  select * into o from public.marketplace_orders where id = p_order_id and payment_terms_version is not null for update;
  select * into pr from public.marketplace_payment_proofs where id = p_proof_id and order_id = p_order_id and upload_state = 'confirmed' for update;
  if o.id is null or pr.id is null then
    raise exception 'mp:not_found' using errcode = '42501';
  end if;
  if p_received and pr.status = 'accepted' or not p_received and pr.status = 'rejected' and o.payment_status = 'receipt_disputed' then
    return jsonb_build_object('order_id', o.id, 'replayed', true);
  end if;
  -- an older image than the one the buyer sent last, or an order that moved on. A rejected receipt may still be accepted: the money can arrive late.
  if o.status <> 'awaiting_payment' or pr.status not in ('submitted', 'rejected') or (not p_received and pr.status <> 'submitted')
     or exists (select 1 from public.marketplace_payment_proofs x where x.order_id = o.id and x.upload_state = 'confirmed' and x.status = 'submitted' and x.id <> pr.id and x.created_at > pr.created_at) then
    raise exception 'mp:proof_not_reviewable' using errcode = '23514';
  end if;
  update public.marketplace_payment_proofs set status = case when p_received then 'accepted' else 'rejected' end, reviewed_by = v_uid, reviewed_at = now() where id = pr.id;
  if p_received then
    return app.marketplace_payment_confirm(o.id, o.paid_now_egp, 'instapay', pr.id::text, v_uid);
  end if;
  perform app.marketplace_order_apply(o.id, 'reject_payment', 'admin', v_uid, '{}'::jsonb);
  return jsonb_build_object('order_id', o.id, 'replayed', false);
end;
$$;

create function public.admin_marketplace_order_refund(p_order_id uuid, p_sent boolean, p_reference text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.marketplace_assert_admin_permission('marketplace_payouts.manage');
  v_ref text := nullif(btrim(p_reference), '');
  v_pay text := case when p_sent then 'refunded' else 'not_collected' end;
  o     public.marketplace_orders;
begin
  if p_sent is null or char_length(coalesce(v_ref, '')) > 200 then
    raise exception 'mp:invalid_payload' using errcode = '22023';
  end if;
  if p_sent and char_length(coalesce(v_ref, '')) < 3 then
    raise exception 'mp:reference_required' using errcode = '22023';
  end if;
  select * into o from public.marketplace_orders where id = p_order_id and payment_terms_version is not null for update;
  if not found then
    raise exception 'mp:not_found' using errcode = '42501';
  end if;
  if o.status = 'cancelled' and o.payment_status = v_pay then
    return jsonb_build_object('order_id', o.id, 'replayed', true);
  end if;
  -- "the money never came" is only an answer while nobody has confirmed that it did
  if o.status <> 'cancelled' or o.payment_status <> 'refund_due' or (not p_sent and o.payment_confirmed_at is not null) then
    raise exception 'mp:invalid_transition' using errcode = '23514';
  end if;
  if p_sent then
    if o.payment_confirmed_at is null then
      perform app.marketplace_payment_ledger_in(o, v_uid, 'found after the order was cancelled');
    end if;
    perform app.marketplace_ledger_post('refund', o.id, 'cancel_refund:' || o.id, jsonb_build_array(
      jsonb_build_object('account', 'buyer_held', 'amount', o.paid_now_egp),
      jsonb_build_object('account', 'platform_cash', 'amount', -o.paid_now_egp)), v_uid, v_ref);
  end if;
  perform set_config('app.marketplace_order_apply', 'on', true);
  update public.marketplace_orders set payment_status = v_pay where id = o.id;
  perform set_config('app.marketplace_order_apply', 'off', true);
  insert into public.marketplace_order_events (order_id, action, from_status, to_status, from_payment, to_payment, actor_user_id, actor_role, note)
  values (o.id, case when p_sent then 'aladdin_refund_sent' else 'payment_not_found' end, o.status, o.status, o.payment_status, v_pay, v_uid, 'admin', v_ref);
  perform app.marketplace_order_notify(o.id, case when p_sent then 'refund_paid' else 'refund_not_found' end, jsonb_build_object('message_ar', v_ref, 'message_en', v_ref));
  return jsonb_build_object('order_id', o.id, 'replayed', false);
end;
$$;

create function public.admin_marketplace_receipts(p_tab text default 'review', p_limit integer default 20, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_review  boolean := app.has_admin_permission('marketplace_receipts.review');
  v_payouts boolean := app.has_admin_permission('marketplace_payouts.manage');
begin
  if p_tab is null or p_tab not in ('review', 'waiting', 'refunds') then
    raise exception 'mp:invalid_payload' using errcode = '22023';
  end if;
  perform app.marketplace_assert_admin_permission(case p_tab when 'refunds' then 'marketplace_payouts.manage' else 'marketplace_receipts.review' end);
  return (
    with open_orders as (
      select o.*, case when o.status = 'cancelled' then 'refunds' when o.payment_status = 'receipt_submitted' then 'review' else 'waiting' end as tab
        from public.marketplace_orders o
       where o.payment_terms_version is not null and (o.status = 'awaiting_payment' or (o.status = 'cancelled' and o.payment_status = 'refund_due')))
    select jsonb_build_object(
      'counts', jsonb_build_object(
        'review', case when v_review then count(*) filter (where x.tab = 'review') end,
        'waiting', case when v_review then count(*) filter (where x.tab = 'waiting') end,
        'refunds', case when v_payouts then count(*) filter (where x.tab = 'refunds') end),
      'total', count(*) filter (where x.tab = p_tab),
      'items', coalesce((select jsonb_agg(i.j order by i.at, i.id) from (
        select t.id, coalesce(t.cancelled_at, pr.created_at, t.placed_at) as at, jsonb_build_object(
            'order_id', t.id, 'order_number', t.order_number, 'buyer_name', t.buyer_name,
            'seller_name', (select org.name from public.organizations org where org.id = t.seller_organization_id),
            'payment_method', t.payment_method, 'amount_egp', t.paid_now_egp, 'total_egp', t.total_egp,
            'placed_at', t.placed_at, 'cancelled_at', t.cancelled_at, 'confirmed', t.payment_confirmed_at is not null,
            'instapay_address', t.instapay_address,
            'resubmit_due_at', (select m.expires_at from public.marketplace_timers m where m.subject_type = 'order' and m.subject_id = t.id and m.kind = 'order_receipt_resubmit' and m.state = 'active'),
            'receipt', case when pr.id is not null then jsonb_build_object('id', pr.id, 'object_key', pr.object_key, 'at', pr.created_at) end) as j
          from open_orders t
          left join lateral (select p.* from public.marketplace_payment_proofs p
                              where p.order_id = t.id and p.upload_state = 'confirmed' and p.status <> 'superseded' order by p.created_at desc, p.id limit 1) pr on true
         where t.tab = p_tab
         order by 2, 1
         limit least(greatest(coalesce(p_limit, 20), 1), 100) offset greatest(coalesce(p_offset, 0), 0)) i), '[]'::jsonb))
    from open_orders x);
end;
$$;

-- whether the showroom's own payment page still means anything
select pg_temp.patch_payment_order('public.marketplace_seller_payment_settings_get(uuid)', E'    ''can_edit'', app.has_capability(p_organization_id, ''org.manage''));',
  E'    ''can_edit'', app.has_capability(p_organization_id, ''org.manage''))\n    || case when app.marketplace_central_payment_on() then jsonb_build_object(''payee'', ''aladdin'') else ''{}''::jsonb end;');

-- ---------------------------------------------------------------------------
-- 8. Grants
-- ---------------------------------------------------------------------------
revoke all on function app.marketplace_pickup_offered(), app.marketplace_order_hidden_from_seller(public.marketplace_orders), app.marketplace_seller_sees_order(uuid),
  app.marketplace_receipt_admin_can_read(text), app.marketplace_payment_ledger_in(public.marketplace_orders, uuid, text),
  app.marketplace_payment_confirm(uuid, numeric, text, text, uuid),
  public.admin_marketplace_receipt_review(uuid, uuid, boolean), public.admin_marketplace_order_refund(uuid, boolean, text),
  public.admin_marketplace_receipts(text, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_marketplace_receipt_review(uuid, uuid, boolean), public.admin_marketplace_order_refund(uuid, boolean, text),
  public.admin_marketplace_receipts(text, integer, integer) to authenticated;
