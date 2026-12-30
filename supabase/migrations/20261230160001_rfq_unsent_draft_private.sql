-- A request that was never sent stays private to the buyer, also after it is cancelled.
-- "status <> 'draft'" stopped protecting it the moment a draft became `cancelled`: the supplier could
-- read it, was notified about it, and the buyer could open a chat on it. submit_rfq is the only way out
-- of draft that sets submitted_at, so a cancelled row without it was never sent.
-- Signatures and grants are unchanged.

-- 1. What the supplier may read. rfq_items follows its parent, and rfq_list runs with the caller's rights.
alter policy rfqs_select_supplier on public.rfqs
  using (
    status <> 'draft'
    and (status <> 'cancelled' or submitted_at is not null)
    and app.is_org_member(supplier_org_id)
  );

-- 2. Cancelling: the supplier is told only about a request that reached them.
create or replace function public.cancel_rfq(p_rfq_id uuid)
returns void language plpgsql security definer set search_path = '' as $fn$
declare v_r public.rfqs;
begin
  select * into v_r from public.rfqs where id = p_rfq_id for update;
  if not found then raise exception 'RFQ not found'; end if;
  if not app.can_create_rfq(v_r.requester_org_id) then
    raise exception 'rfq.create required' using errcode = '42501';
  end if;
  if v_r.status in ('closed', 'cancelled') then
    raise exception 'this RFQ is already finalized' using errcode = '22023';
  end if;
  update public.quotations set status = 'rejected', decided_at = now(), decided_by = (select auth.uid()),
    version = version + 1
  where rfq_id = p_rfq_id and status in ('draft', 'submitted');
  update public.rfqs set status = 'cancelled', version = version + 1 where id = p_rfq_id;
  perform app.record_audit_event('rfq.cancelled', 'rfq', p_rfq_id, v_r.requester_org_id, '{}'::jsonb);
  if v_r.status <> 'draft' then
    perform app.notify_org(
      v_r.supplier_org_id, 'rfq.respond',
      'rfq.cancelled', 'rfq', p_rfq_id,
      '/b2b/rfqs/' || p_rfq_id::text,
      'notifications.rfq.cancelled.title', 'notifications.rfq.cancelled.body',
      jsonb_build_object('requester_name', app.org_display_name(v_r.requester_org_id)));
  end if;
end;
$fn$;

-- 3. Chat visibility tracks the policy above.
create or replace function app.conversation_parties(
  p_subject_type text,
  p_subject_id   uuid
)
returns table (requester_org_id uuid, supplier_org_id uuid, visible boolean)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  if p_subject_type = 'rfq' then
    return query
      select r.requester_org_id, r.supplier_org_id,
             (r.status <> 'draft' and (r.status <> 'cancelled' or r.submitted_at is not null))
      from public.rfqs r
      where r.id = p_subject_id;

  elsif p_subject_type = 'quotation' then
    return query
      select q.requester_org_id, q.supplier_org_id, (q.status <> 'draft')
      from public.quotations q
      where q.id = p_subject_id;

  -- Both parties can see an order from the moment it exists.
  elsif p_subject_type = 'order' then
    return query
      select o.requester_org_id, o.supplier_org_id, true
      from public.orders o
      where o.id = p_subject_id;

  else
    raise exception 'unsupported conversation subject type: %', p_subject_type
      using errcode = '22023';
  end if;
end;
$fn$;
