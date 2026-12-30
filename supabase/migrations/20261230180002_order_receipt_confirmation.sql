-- The buyer confirms receipt (owner decisions 2026-12-30). Before this, only a project completed by the supplier completed an
-- order: a plain sale of goods could never finish, and the buyer had no say.
--   in_progress -> delivered    the supplier marks it, or completes its project
--   delivered   -> completed    the buyer confirms receipt; nothing completes it by itself
--   delivered   -> in_progress  the buyer reports a problem, with the reason

alter table public.orders
  add column delivered_at      timestamptz,
  add column issue_note        text,
  add column issue_reported_at timestamptz,
  add constraint ck_orders_issue check (
    (issue_note is null) = (issue_reported_at is null) and (issue_note is null or char_length(issue_note) between 3 and 1000));
comment on column public.orders.delivered_at is 'When the supplier last marked the order delivered. Empty again after the buyer reports a problem.';
comment on column public.orders.issue_note is 'The last problem the buyer reported on a delivery. It stays as history after a new delivery.';

create function pg_temp.extend_order_check(p_table regclass, p_constraint text, p_new text[])
returns void language plpgsql as $f$
declare
  v_def  text;
  v_vals text[];
begin
  select pg_get_constraintdef(c.oid) into v_def from pg_constraint c where c.conrelid = p_table and c.conname = p_constraint;
  if v_def is null then raise exception 'constraint % not found', p_constraint; end if;
  select coalesce(array_agg(distinct m[1]), '{}') into v_vals from regexp_matches(v_def, '''([^'']+)''::text', 'g') as m;
  if not ('order.completed' = any(v_vals)) then raise exception 'constraint % has an unexpected shape', p_constraint; end if;
  v_vals := (select array_agg(distinct x order by x) from unnest(v_vals || p_new) x);
  execute format('alter table %s drop constraint %I', p_table, p_constraint);
  execute format('alter table %s add constraint %I check (event_type in (%s))', p_table, p_constraint,
                 (select string_agg(quote_literal(x), ', ' order by x) from unnest(v_vals) x));
end;
$f$;
select app.audit_actions_add(array['order.delivered', 'order.issue_reported']);
select pg_temp.extend_order_check('public.notifications'::regclass, 'ck_notifications_event_type_known',
  array['order.delivered', 'order.issue_reported']);
select pg_temp.extend_order_check('public.organization_activity_events'::regclass, 'organization_activity_events_event_type_check',
  array['order.delivered', 'order.issue_reported']);

-- Small changes to live definitions. Each one stops the migration if the text it replaces is not there exactly once.
create function pg_temp.patch_function(p_function regprocedure, p_old text, p_new text)
returns void language plpgsql as $f$
declare v_def text := replace(pg_get_functiondef(p_function), chr(13), '');
begin
  if length(v_def) - length(replace(v_def, p_old, '')) <> length(p_old) then
    raise exception '% has an unexpected shape', p_function;
  end if;
  execute replace(v_def, p_old, p_new);
end;
$f$;
-- The activity feed's own list (the audit writer projects only what is in it).
select pg_temp.patch_function('app.activity_event_types()', '''order.completed'',', '''order.completed'', ''order.delivered'', ''order.issue_reported'',');
-- An order that waits for the buyer is still open.
select pg_temp.patch_function(p.oid::regprocedure, 'o.status in (''confirmed'', ''in_progress'')', 'o.status in (''confirmed'', ''in_progress'', ''delivered'')')
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'showroom_home_metrics';
-- The seller's authorization is checked on the seller's steps. The buyer's answer to a delivery must not depend on it.
select pg_temp.patch_function('app.showroom_order_guard()', 'new.status in (''in_progress'',''completed'')',
  '(old.status <> ''delivered'' and new.status in (''in_progress'',''delivered'',''completed''))');

-- The one place an order becomes delivered. Internal: the callers authorize.
create function app.set_order_delivered(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $fn$
declare v_o public.orders;
begin
  update public.orders set status = 'delivered', delivered_at = now(), version = version + 1
  where id = p_order_id and status = 'in_progress' returning * into v_o;
  if not found then return; end if;
  perform app.record_audit_event('order.delivered', 'order', p_order_id, v_o.supplier_org_id, '{}'::jsonb);
  perform app.notify_org(
    v_o.requester_org_id, 'order.create',
    'order.delivered', 'order', p_order_id,
    '/b2b/orders/' || p_order_id::text,
    'notifications.order.delivered.title', 'notifications.order.delivered.body',
    jsonb_build_object('supplier_name', app.org_display_name(v_o.supplier_org_id)));
end;
$fn$;
revoke all on function app.set_order_delivered(uuid) from public, anon, authenticated, service_role;

create function public.mark_order_delivered(
  p_order_id         uuid,
  p_expected_version integer
) returns integer language plpgsql security definer set search_path = '' as $fn$
declare v_o public.orders;
begin
  select * into v_o from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  if not app.is_org_member(v_o.supplier_org_id) or not app.can_manage_order(v_o.supplier_org_id) then
    raise exception 'order.manage required' using errcode = '42501';
  end if;
  if v_o.status <> 'in_progress' then
    raise exception 'only an in-progress order can be delivered' using errcode = '22023';
  end if;
  if v_o.version <> p_expected_version then
    raise exception 'order was modified concurrently' using errcode = 'VC001';
  end if;
  -- An open project delivers its order when it is completed.
  if exists (select 1 from public.projects p where p.order_id = p_order_id and p.status <> 'completed') then
    raise exception 'complete the project to deliver this order' using errcode = '22023';
  end if;
  perform app.set_order_delivered(p_order_id);
  return v_o.version + 1;
end;
$fn$;
comment on function public.mark_order_delivered(uuid, integer) is
  'The supplier says the order was delivered. The buyer is asked to confirm receipt.';

create function public.confirm_order_receipt(
  p_order_id         uuid,
  p_expected_version integer
) returns integer language plpgsql security definer set search_path = '' as $fn$
declare v_o public.orders;
begin
  select * into v_o from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  if not app.is_org_member(v_o.requester_org_id) or not app.can_create_order(v_o.requester_org_id) then
    raise exception 'order.create required' using errcode = '42501';
  end if;
  if v_o.status <> 'delivered' then
    raise exception 'only a delivered order can be confirmed' using errcode = '22023';
  end if;
  if v_o.version <> p_expected_version then
    raise exception 'order was modified concurrently' using errcode = 'VC001';
  end if;
  update public.orders set status = 'completed', completed_at = now(), version = version + 1 where id = p_order_id;
  perform app.record_audit_event('order.completed', 'order', p_order_id, v_o.requester_org_id,
    jsonb_build_object('receipt_confirmed', true));
  perform app.notify_org(
    v_o.supplier_org_id, 'order.manage',
    'order.completed', 'order', p_order_id,
    '/b2b/orders/' || p_order_id::text,
    'notifications.order.received.title', 'notifications.order.received.body',
    jsonb_build_object('requester_name', app.org_display_name(v_o.requester_org_id)));
  return v_o.version + 1;
end;
$fn$;
comment on function public.confirm_order_receipt(uuid, integer) is
  'The buyer confirms that a delivered order arrived. This is what completes an order.';

create function public.report_order_issue(
  p_order_id         uuid,
  p_expected_version integer,
  p_note             text
) returns integer language plpgsql security definer set search_path = '' as $fn$
declare v_o public.orders; v_note text := btrim(coalesce(p_note, ''));
begin
  select * into v_o from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  if not app.is_org_member(v_o.requester_org_id) or not app.can_create_order(v_o.requester_org_id) then
    raise exception 'order.create required' using errcode = '42501';
  end if;
  if v_o.status <> 'delivered' then
    raise exception 'a problem can only be reported on a delivered order' using errcode = '22023';
  end if;
  if v_o.version <> p_expected_version then
    raise exception 'order was modified concurrently' using errcode = 'VC001';
  end if;
  if char_length(v_note) not between 3 and 1000 then
    raise exception 'the problem needs 3 to 1000 characters' using errcode = '22023';
  end if;
  update public.orders
     set status = 'in_progress', delivered_at = null, issue_note = v_note, issue_reported_at = now(), version = version + 1
   where id = p_order_id;
  -- The text stays on the order; the audit trail says only that there was one.
  perform app.record_audit_event('order.issue_reported', 'order', p_order_id, v_o.requester_org_id, '{}'::jsonb);
  perform app.notify_org(
    v_o.supplier_org_id, 'order.manage',
    'order.issue_reported', 'order', p_order_id,
    '/b2b/orders/' || p_order_id::text,
    'notifications.order.issue_reported.title', 'notifications.order.issue_reported.body',
    jsonb_build_object('requester_name', app.org_display_name(v_o.requester_org_id)));
  return v_o.version + 1;
end;
$fn$;
comment on function public.report_order_issue(uuid, integer, text) is
  'The buyer reports a problem with a delivery. The order goes back to the supplier, who can deliver it again.';

revoke all on function public.mark_order_delivered(uuid, integer), public.confirm_order_receipt(uuid, integer),
  public.report_order_issue(uuid, integer, text) from public, anon, authenticated, service_role;
grant execute on function public.mark_order_delivered(uuid, integer), public.confirm_order_receipt(uuid, integer),
  public.report_order_issue(uuid, integer, text) to authenticated;

-- Completing the project now delivers its order instead of completing it.
create or replace function public.complete_project(
  p_project_id       uuid,
  p_expected_version integer
) returns integer language plpgsql security definer set search_path = '' as $fn$
declare v_p public.projects;
begin
  select * into v_p from public.projects where id = p_project_id for update;
  if not found then raise exception 'project not found'; end if;
  if not app.can_write_project(v_p.executing_org_id) then
    raise exception 'project.write required' using errcode = '42501';
  end if;
  if v_p.status <> 'active' then
    raise exception 'only an active project can be completed' using errcode = '22023';
  end if;
  if v_p.version <> p_expected_version then
    raise exception 'project was modified concurrently' using errcode = 'VC001';
  end if;
  update public.projects set status = 'completed', completed_at = now(), version = version + 1
  where id = p_project_id;
  perform app.record_audit_event('project.completed', 'project', p_project_id, v_p.executing_org_id,
    jsonb_build_object('order_id', v_p.order_id));
  perform app.notify_org(
    v_p.requester_org_id, 'project.write',
    'project.completed', 'project', p_project_id,
    '/b2b/projects/' || p_project_id::text,
    'notifications.project.completed.title', 'notifications.project.completed.body',
    jsonb_build_object('executing_name', app.org_display_name(v_p.executing_org_id)));
  perform app.set_order_delivered(v_p.order_id);
  return v_p.version + 1;
end;
$fn$;
notify pgrst, 'reload schema';
