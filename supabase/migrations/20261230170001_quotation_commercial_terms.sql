-- Discount, tax, transport and payment terms on a quotation, and their frozen copy on the order.
-- total = subtotal - discount + transport + added tax. Until now total was always equal to subtotal.
-- NULL means "not stated", which the buyer sees as such: a transport of 0 is free transport, not a missing answer.
-- Existing quotations and orders keep their totals.

alter table public.quotations
  add column discount_type           text,
  add column discount_value          numeric(14, 2) not null default 0,
  add column discount_amount         numeric(16, 2) not null default 0,
  add column transport_amount        numeric(14, 2),
  add column tax_mode                text,
  add column tax_rate                numeric(5, 2),
  add column tax_on_transport        boolean not null default false,
  add column tax_amount              numeric(16, 2) not null default 0,
  add column payment_terms           text,
  add column payment_advance_percent numeric(5, 2),
  add column payment_credit_days     integer,
  add column payment_note            text,
  add constraint ck_quotations_discount check (
    case when discount_type is null then discount_value = 0
         when discount_type = 'percent' then discount_value > 0 and discount_value < 100
         when discount_type = 'amount' then discount_value > 0 and discount_value <= 1000000000
         else false end),
  add constraint ck_quotations_transport check (transport_amount is null or transport_amount between 0 and 1000000000),
  add constraint ck_quotations_tax check (
    case when tax_mode = 'added' then tax_rate is not null and tax_rate > 0 and tax_rate <= 100
         when tax_mode is null or tax_mode in ('included', 'none') then tax_rate is null and not tax_on_transport
         else false end),
  add constraint ck_quotations_payment check (
    (payment_terms is null or payment_terms in ('advance_full', 'advance_balance', 'on_delivery', 'credit', 'other'))
    and case when payment_terms = 'advance_balance'
             then payment_advance_percent is not null and payment_advance_percent > 0 and payment_advance_percent < 100
             else payment_advance_percent is null end
    and case when payment_terms = 'credit'
             then payment_credit_days is not null and payment_credit_days between 1 and 365
             else payment_credit_days is null end
    and (payment_note is null or char_length(payment_note) <= 1000));
comment on column public.quotations.discount_value is 'What the supplier typed: a percentage or an amount, by discount_type. discount_amount is the result in EGP.';
comment on column public.quotations.transport_amount is 'NULL: not stated. 0: free.';
comment on column public.quotations.tax_mode is 'added: tax_rate is added to the total. included: the prices already include tax. none: no tax. NULL: not stated.';

-- The order is a snapshot of an accepted quotation, so it carries the same columns; the rules were enforced there.
alter table public.orders
  add column discount_type           text,
  add column discount_value          numeric(14, 2) not null default 0,
  add column discount_amount         numeric(16, 2) not null default 0,
  add column transport_amount        numeric(14, 2),
  add column tax_mode                text,
  add column tax_rate                numeric(5, 2),
  add column tax_on_transport        boolean not null default false,
  add column tax_amount              numeric(16, 2) not null default 0,
  add column payment_terms           text,
  add column payment_advance_percent numeric(5, 2),
  add column payment_credit_days     integer,
  add column payment_note            text;

create or replace function app.recompute_quotation_totals(p_quotation_id uuid)
returns void language sql security definer set search_path = '' as $fn$
  update public.quotations q set
    subtotal        = g.goods,
    discount_amount = d.discount,
    tax_amount      = x.tax,
    total           = g.goods - d.discount + coalesce(q.transport_amount, 0) + x.tax
  from
    (select coalesce(sum(i.line_total), 0)::numeric(16, 2) as goods
     from public.quotation_items i where i.quotation_id = p_quotation_id) g,
    lateral (select case q0.discount_type
                      when 'percent' then round(g.goods * q0.discount_value / 100, 2)
                      when 'amount' then least(q0.discount_value, g.goods)
                      else 0 end as discount
             from public.quotations q0 where q0.id = p_quotation_id) d,
    lateral (select case when q1.tax_mode = 'added' then round(
                      (g.goods - d.discount + case when q1.tax_on_transport then coalesce(q1.transport_amount, 0) else 0 end)
                      * q1.tax_rate / 100, 2) else 0 end as tax
             from public.quotations q1 where q1.id = p_quotation_id) x
  where q.id = p_quotation_id;
$fn$;

-- Replaces all the terms of a draft. A value that does not belong to the chosen option is refused by the table's checks.
create function public.set_quotation_terms(
  p_quotation_id            uuid,
  p_expected_version        integer,
  p_discount_type           text    default null,
  p_discount_value          numeric default null,
  p_transport_amount        numeric default null,
  p_tax_mode                text    default null,
  p_tax_rate                numeric default null,
  p_tax_on_transport        boolean default false,
  p_payment_terms           text    default null,
  p_payment_advance_percent numeric default null,
  p_payment_credit_days     integer default null,
  p_payment_note            text    default null
) returns integer language plpgsql security definer set search_path = '' as $fn$
declare v_q public.quotations;
begin
  select * into v_q from public.quotations where id = p_quotation_id for update;
  if not found then raise exception 'quotation not found'; end if;
  perform app.assert_can_edit_quotation_draft(v_q);
  if v_q.version <> p_expected_version then
    raise exception 'quotation was modified concurrently' using errcode = 'VC001';
  end if;
  begin
    update public.quotations set
      discount_type           = p_discount_type,
      discount_value          = coalesce(round(p_discount_value, 2), 0),
      transport_amount        = round(p_transport_amount, 2),
      tax_mode                = p_tax_mode,
      tax_rate                = round(p_tax_rate, 2),
      tax_on_transport        = coalesce(p_tax_on_transport, false),
      payment_terms           = p_payment_terms,
      payment_advance_percent = round(p_payment_advance_percent, 2),
      payment_credit_days     = p_payment_credit_days,
      payment_note            = nullif(btrim(p_payment_note), ''),
      version                 = version + 1
    where id = p_quotation_id;
  exception when check_violation or numeric_value_out_of_range then
    raise exception 'the quotation terms are not valid' using errcode = '22023';
  end;
  perform app.recompute_quotation_totals(p_quotation_id);
  perform app.record_audit_event('quotation.updated', 'quotation', p_quotation_id, v_q.supplier_org_id,
    jsonb_build_object('section', 'terms'));
  return v_q.version + 1;
end;
$fn$;
comment on function public.set_quotation_terms(uuid, integer, text, numeric, numeric, text, numeric, boolean, text, numeric, integer, text) is
  'The supplier sets the discount, transport, tax and payment terms of a draft quotation. The totals are recomputed.';
revoke all on function public.set_quotation_terms(uuid, integer, text, numeric, numeric, text, numeric, boolean, text, numeric, integer, text)
  from public, anon, authenticated, service_role;
grant execute on function public.set_quotation_terms(uuid, integer, text, numeric, numeric, text, numeric, boolean, text, numeric, integer, text)
  to authenticated;

-- The current body (20261230100001) plus one check: a discount cannot swallow the goods.
create or replace function public.submit_quotation(
  p_quotation_id     uuid,
  p_expected_version integer
) returns integer language plpgsql security definer set search_path = '' as $fn$
declare v_q public.quotations; v_zero integer; v_total numeric;
begin
  select * into v_q from public.quotations where id = p_quotation_id for update;
  if not found then raise exception 'quotation not found'; end if;
  if not app.can_respond_rfq(v_q.supplier_org_id) then
    raise exception 'rfq.respond required' using errcode = '42501';
  end if;
  if v_q.status <> 'draft' then
    raise exception 'only a draft quotation can be submitted' using errcode = '22023';
  end if;
  if v_q.version <> p_expected_version then
    raise exception 'quotation was modified concurrently' using errcode = 'VC001';
  end if;
  -- The validity date is the last day the offer holds, as a calendar day in Egypt.
  if v_q.validity_date < (now() at time zone 'Africa/Cairo')::date then
    raise exception 'the quotation validity date has passed' using errcode = '22023';
  end if;
  perform app.recompute_quotation_totals(p_quotation_id);
  select subtotal, discount_amount into v_q.subtotal, v_q.discount_amount from public.quotations where id = p_quotation_id;
  if v_q.subtotal <= 0 then
    raise exception 'price every line before submitting the quotation' using errcode = '22023';
  end if;
  select count(*) into v_zero from public.quotation_items where quotation_id = p_quotation_id and unit_price <= 0;
  if v_zero > 0 then
    raise exception 'every line must have a price before the quotation can be submitted' using errcode = '22023';
  end if;
  if v_q.discount_amount >= v_q.subtotal then
    raise exception 'the discount must be less than the goods total' using errcode = '22023';
  end if;
  update public.quotations set status = 'submitted', submitted_at = now(), version = version + 1
  where id = p_quotation_id;
  -- Reflect on the RFQ (only if still open — do not disturb a cancelled RFQ).
  update public.rfqs set status = 'quoted', version = version + 1
  where id = v_q.rfq_id and status in ('submitted', 'quoted');
  perform app.record_audit_event('quotation.submitted', 'quotation', p_quotation_id, v_q.supplier_org_id,
    jsonb_build_object('rfq_id', v_q.rfq_id, 'total', v_q.total));
  -- Notify the REQUESTER side (the counterparty), which holds quote.decide.
  -- The total is re-read post-recompute: a notice the buyer reads must not carry
  -- a pre-pricing figure. The audit metadata above is left exactly as it was.
  select total into v_total from public.quotations where id = p_quotation_id;
  perform app.notify_org(
    v_q.requester_org_id, 'quote.decide',
    'quotation.submitted', 'quotation', p_quotation_id,
    '/b2b/quotations/' || p_quotation_id::text,
    'notifications.quotation.submitted.title', 'notifications.quotation.submitted.body',
    jsonb_build_object(
      'supplier_name', app.org_display_name(v_q.supplier_org_id),
      'total',         v_total));
  return v_q.version + 1;
end;
$fn$;

-- The current body (20260822090002) plus the terms in the snapshot.
create or replace function public.create_order_from_quotation(p_quotation_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $fn$
declare v_q public.quotations; v_r public.rfqs; v_id uuid;
begin
  select * into v_q from public.quotations where id = p_quotation_id for update;
  if not found then raise exception 'quotation not found'; end if;
  -- Only the requester (buyer) commits an accepted quotation into an order.
  if not app.is_org_member(v_q.requester_org_id) then
    raise exception 'not a member of the requester organization' using errcode = '42501';
  end if;
  if not app.can_create_order(v_q.requester_org_id) then
    raise exception 'order.create required' using errcode = '42501';
  end if;
  if v_q.status <> 'accepted' then
    raise exception 'an order can only be created from an accepted quotation' using errcode = '22023';
  end if;
  if exists (select 1 from public.orders where quotation_id = p_quotation_id) then
    raise exception 'an order already exists for this quotation' using errcode = '23505';
  end if;
  select * into v_r from public.rfqs where id = v_q.rfq_id;
  insert into public.orders (
    quotation_id, rfq_id, requester_org_id, supplier_org_id, requester_branch_id,
    title, note, subtotal, total, created_by,
    discount_type, discount_value, discount_amount, transport_amount, tax_mode, tax_rate, tax_on_transport, tax_amount,
    payment_terms, payment_advance_percent, payment_credit_days, payment_note)
  values (
    p_quotation_id, v_q.rfq_id, v_q.requester_org_id, v_q.supplier_org_id, v_r.requester_branch_id,
    v_r.title, v_q.note, v_q.subtotal, v_q.total, (select auth.uid()),
    v_q.discount_type, v_q.discount_value, v_q.discount_amount, v_q.transport_amount, v_q.tax_mode, v_q.tax_rate, v_q.tax_on_transport, v_q.tax_amount,
    v_q.payment_terms, v_q.payment_advance_percent, v_q.payment_credit_days, v_q.payment_note)
  returning id into v_id;
  -- Freeze the priced lines from the quotation.
  insert into public.order_items (order_id, product_name, unit, quantity, unit_price)
  select v_id, qi.product_name, qi.unit, qi.quantity, qi.unit_price
  from public.quotation_items qi where qi.quotation_id = p_quotation_id;
  perform app.record_audit_event('order.created', 'order', v_id, v_q.requester_org_id,
    jsonb_build_object('quotation_id', p_quotation_id, 'supplier_org_id', v_q.supplier_org_id, 'total', v_q.total));
  -- The buyer committed; the SUPPLIER side has work to accept and manage.
  perform app.notify_org(
    v_q.supplier_org_id, 'order.manage',
    'order.created', 'order', v_id,
    '/b2b/orders/' || v_id::text,
    'notifications.order.created.title', 'notifications.order.created.body',
    jsonb_build_object(
      'requester_name', app.org_display_name(v_q.requester_org_id),
      'total',          v_q.total));
  return v_id;
end;
$fn$;
