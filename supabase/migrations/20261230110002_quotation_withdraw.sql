-- The supplier can withdraw a sent quotation, until the buyer decides. Before this, a quotation with a mistake, or one that
-- had expired, blocked a new one until the buyer rejected it.

create or replace function pg_temp.extend_quote_check(p_table regclass, p_constraint text, p_column text, p_new text)
returns void language plpgsql as $f$
declare
  v_def  text;
  v_vals text[];
begin
  select pg_get_constraintdef(c.oid) into v_def from pg_constraint c where c.conrelid = p_table and c.conname = p_constraint;
  if v_def is null then raise exception 'constraint % not found', p_constraint; end if;
  select coalesce(array_agg(distinct m[1]), '{}') into v_vals from regexp_matches(v_def, '''([^'']+)''::text', 'g') as m;
  if not ('quotation.rejected' = any(v_vals)) then raise exception 'constraint % has an unexpected shape', p_constraint; end if;
  v_vals := (select array_agg(distinct x order by x) from unnest(v_vals || p_new) x);
  execute format('alter table %s drop constraint %I', p_table, p_constraint);
  execute format('alter table %s add constraint %I check (%I in (%s))', p_table, p_constraint, p_column,
                 (select string_agg(quote_literal(x), ', ' order by x) from unnest(v_vals) x));
end;
$f$;
select app.audit_actions_add(array['quotation.withdrawn']);
select pg_temp.extend_quote_check('public.notifications'::regclass, 'ck_notifications_event_type_known', 'event_type', 'quotation.withdrawn');
select pg_temp.extend_quote_check('public.organization_activity_events'::regclass, 'organization_activity_events_event_type_check',
  'event_type', 'quotation.withdrawn');

-- The activity feed's own list (the audit writer projects only what is in it).
do $do$
declare
  v_def text := replace(pg_get_functiondef('app.activity_event_types()'::regprocedure), chr(13), '');
  v_old constant text := '''quotation.rejected'',';
begin
  if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
    raise exception 'app.activity_event_types has an unexpected shape';
  end if;
  execute replace(v_def, v_old, v_old || ' ''quotation.withdrawn'',');
end $do$;

-- One live quotation per RFQ: a withdrawn one frees the RFQ, as a rejected one does.
drop index public.uq_quotations_rfq_live;
create unique index uq_quotations_rfq_live on public.quotations (rfq_id)
  where status not in ('rejected', 'withdrawn');

create function public.withdraw_quotation(
  p_quotation_id     uuid,
  p_expected_version integer
) returns integer language plpgsql security definer set search_path = '' as $fn$
declare v_q public.quotations;
begin
  select * into v_q from public.quotations where id = p_quotation_id for update;
  if not found then raise exception 'quotation not found'; end if;
  if not app.can_respond_rfq(v_q.supplier_org_id) then
    raise exception 'rfq.respond required' using errcode = '42501';
  end if;
  if v_q.status <> 'submitted' then
    raise exception 'only a submitted quotation can be withdrawn' using errcode = '22023';
  end if;
  if v_q.version <> p_expected_version then
    raise exception 'quotation was modified concurrently' using errcode = 'VC001';
  end if;
  -- decided_at and decided_by stay empty: they belong to the buyer's decision.
  update public.quotations set status = 'withdrawn', version = version + 1 where id = p_quotation_id;
  -- The request waits for a price again.
  update public.rfqs set status = 'submitted', version = version + 1
  where id = v_q.rfq_id and status = 'quoted';
  perform app.record_audit_event('quotation.withdrawn', 'quotation', p_quotation_id, v_q.supplier_org_id,
    jsonb_build_object('rfq_id', v_q.rfq_id));
  -- The buyer may be about to accept it.
  perform app.notify_org(
    v_q.requester_org_id, 'quote.decide',
    'quotation.withdrawn', 'quotation', p_quotation_id,
    '/b2b/quotations/' || p_quotation_id::text,
    'notifications.quotation.withdrawn.title', 'notifications.quotation.withdrawn.body',
    jsonb_build_object('supplier_name', app.org_display_name(v_q.supplier_org_id)));
  return v_q.version + 1;
end;
$fn$;
comment on function public.withdraw_quotation(uuid, integer) is
  'The supplier takes back a sent quotation the buyer has not decided. The RFQ waits for a new one, and the buyer is told.';
revoke all on function public.withdraw_quotation(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.withdraw_quotation(uuid, integer) to authenticated;
