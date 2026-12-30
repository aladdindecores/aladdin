-- A quotation's validity date was only displayed: an expired quotation could be sent and accepted.
-- `submit_quotation` now refuses a date that has passed, and `decide_quotation` refuses to accept an expired quotation.
-- Both bodies are the current ones (20260822090002, with the VC001 code of 20261015090045) plus that one check; a
-- quotation with no validity date is unaffected. `create or replace` keeps the existing grants.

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
  select subtotal into v_q.subtotal from public.quotations where id = p_quotation_id;
  if v_q.subtotal <= 0 then
    raise exception 'price every line before submitting the quotation' using errcode = '22023';
  end if;
  select count(*) into v_zero from public.quotation_items where quotation_id = p_quotation_id and unit_price <= 0;
  if v_zero > 0 then
    raise exception 'every line must have a price before the quotation can be submitted' using errcode = '22023';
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

create or replace function public.decide_quotation(
  p_quotation_id     uuid,
  p_accept           boolean,
  p_expected_version integer
) returns integer language plpgsql security definer set search_path = '' as $fn$
declare v_q public.quotations;
begin
  select * into v_q from public.quotations where id = p_quotation_id for update;
  if not found then raise exception 'quotation not found'; end if;
  if not app.is_org_member(v_q.requester_org_id) then
    raise exception 'not a member of the requester organization' using errcode = '42501';
  end if;
  if not app.can_decide_quote(v_q.requester_org_id) then
    raise exception 'quote.decide required' using errcode = '42501';
  end if;
  if v_q.status <> 'submitted' then
    raise exception 'only a submitted quotation can be decided' using errcode = '22023';
  end if;
  if v_q.version <> p_expected_version then
    raise exception 'quotation was modified concurrently' using errcode = 'VC001';
  end if;
  -- An expired offer cannot be accepted. It can still be rejected, which lets the supplier send a new one.
  if p_accept and v_q.validity_date < (now() at time zone 'Africa/Cairo')::date then
    raise exception 'the quotation has expired' using errcode = '22023';
  end if;
  update public.quotations set
    status = case when p_accept then 'accepted'::public.quotation_status else 'rejected'::public.quotation_status end,
    decided_at = now(), decided_by = (select auth.uid()), version = version + 1
  where id = p_quotation_id;
  if p_accept then
    -- READY FOR ORDER: close the RFQ (terminal). No order created (Sprint 10).
    update public.rfqs set status = 'closed', closed_at = now(), version = version + 1
    where id = v_q.rfq_id;
    perform app.record_audit_event('quotation.accepted', 'quotation', p_quotation_id, v_q.requester_org_id,
      jsonb_build_object('rfq_id', v_q.rfq_id, 'total', v_q.total));
    perform app.record_audit_event('rfq.closed', 'rfq', v_q.rfq_id, v_q.requester_org_id,
      jsonb_build_object('quotation_id', p_quotation_id));
    -- The decision travels back to the SUPPLIER side, which holds quote.submit.
    perform app.notify_org(
      v_q.supplier_org_id, 'quote.submit',
      'quotation.accepted', 'quotation', p_quotation_id,
      '/b2b/quotations/' || p_quotation_id::text,
      'notifications.quotation.accepted.title', 'notifications.quotation.accepted.body',
      jsonb_build_object(
        'requester_name', app.org_display_name(v_q.requester_org_id),
        'total',          v_q.total));
  else
    -- Reopen the RFQ for revision (supplier may create a fresh quotation).
    update public.rfqs set status = 'quoted', version = version + 1
    where id = v_q.rfq_id and status not in ('closed', 'cancelled');
    perform app.record_audit_event('quotation.rejected', 'quotation', p_quotation_id, v_q.requester_org_id,
      jsonb_build_object('rfq_id', v_q.rfq_id));
    perform app.notify_org(
      v_q.supplier_org_id, 'quote.submit',
      'quotation.rejected', 'quotation', p_quotation_id,
      '/b2b/quotations/' || p_quotation_id::text,
      'notifications.quotation.rejected.title', 'notifications.quotation.rejected.body',
      jsonb_build_object('requester_name', app.org_display_name(v_q.requester_org_id)));
  end if;
  return v_q.version + 1;
end;
$fn$;
