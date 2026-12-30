-- The account between Aladdin and each showroom (ADR-0046): what is paid out, what the showroom owes, and what happens when it is late.
--
-- WHAT
--   1. Settlements: one transfer (payout to the showroom, or debt paid by it) and the orders it covers.
--   2. The account: every order's remaining amount = its net in the ledger - what settlements already took.
--      A return after a payout therefore becomes a new amount by itself.
--   3. The payout, the debt receipt and its review. One lock per showroom: two admins cannot pay the same orders.
--   4. app.marketplace_showroom_stop: a showroom that owes too much, or for too long.
--   5. A daily check that warns the showroom, run with the existing timers.
--
-- An order follows its own terms. The limits of the account (auto_deduct, max_owed_egp, owed_grace_days, owed_action) are the current settings.

create or replace function pg_temp.patch_central_accounts(p_fn regprocedure, p_old text, p_new text)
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
-- 1. Tables
-- ---------------------------------------------------------------------------
-- The receipt of a debt is a payment proof that belongs to an organization instead of an order.
alter table public.marketplace_payment_proofs
  add column organization_id uuid references public.organizations (id) on delete restrict,
  drop constraint ck_mp_proofs_owner,
  drop constraint ck_mp_proofs_purpose,
  add constraint ck_mp_proofs_owner check (order_id is not null or checkout_session_id is not null or organization_id is not null),
  add constraint ck_mp_proofs_purpose check (purpose in ('initial', 'resubmission', 'account') and (purpose = 'account') = (organization_id is not null));
comment on column public.marketplace_payment_proofs.organization_id is 'The showroom that paid Aladdin what it owed. Only for purpose "account".';
create index ix_mp_proofs_organization on public.marketplace_payment_proofs (organization_id, created_at) where organization_id is not null;

create table public.marketplace_settlements (
  id                     uuid primary key default gen_random_uuid(),
  seller_organization_id uuid not null references public.organizations (id) on delete restrict,
  direction              text not null,
  amount_egp             numeric(12, 2) not null,
  state                  text not null,
  reference              text,
  account_address        text,
  account_name           text,
  proof_id               uuid unique references public.marketplace_payment_proofs (id) on delete restrict,
  note                   text,
  idempotency_key        text not null unique,
  created_by             uuid references public.users (id) on delete set null,
  created_at             timestamptz not null default now(),
  closed_by              uuid references public.users (id) on delete set null,
  closed_at              timestamptz,
  constraint ck_mp_settlements_direction check (direction in ('payout', 'debt') and (direction = 'debt') = (proof_id is not null)),
  constraint ck_mp_settlements_amount check (amount_egp >= 0 and (direction = 'payout' or amount_egp > 0)),
  constraint ck_mp_settlements_state check (state in ('pending', 'confirmed', 'refused') and (state = 'pending') = (closed_at is null)
    and (direction = 'debt' or state = 'confirmed')),
  constraint ck_mp_settlements_reference check (reference is null or char_length(reference) between 3 and 200),
  constraint ck_mp_settlements_payout check (direction = 'debt' or amount_egp = 0 or (reference is not null and account_address is not null)),
  constraint ck_mp_settlements_note check (note is null or char_length(note) <= 300)
);
comment on table public.marketplace_settlements is
  'One transfer between Aladdin and a showroom: a payout, or a debt the showroom paid (pending until an admin sees the money). A payout of zero closes equal sums.';
create unique index uq_mp_settlements_pending on public.marketplace_settlements (seller_organization_id) where state = 'pending';
create index ix_mp_settlements_seller on public.marketplace_settlements (seller_organization_id, created_at desc);
create index ix_mp_settlements_closed on public.marketplace_settlements (closed_at desc) where closed_at is not null;

create table public.marketplace_settlement_orders (
  settlement_id uuid not null references public.marketplace_settlements (id) on delete restrict,
  order_id      uuid not null references public.marketplace_orders (id) on delete restrict,
  amount_egp    numeric(12, 2) not null,
  primary key (settlement_id, order_id),
  constraint ck_mp_settlement_orders_amount check (amount_egp <> 0)
);
comment on table public.marketplace_settlement_orders is 'What a settlement took from each order: + went to the showroom, - came off it.';
create index ix_mp_settlement_orders_order on public.marketplace_settlement_orders (order_id);

create table public.marketplace_account_notices (
  seller_organization_id uuid references public.organizations (id) on delete cascade,
  kind                   text not null,
  on_date                date not null,
  created_at             timestamptz not null default now(),
  constraint ck_mp_account_notices_kind check (kind in ('checked', 'due_soon', 'late') and (kind = 'checked') = (seller_organization_id is null)),
  constraint uq_mp_account_notices unique nulls not distinct (seller_organization_id, kind, on_date)
);
comment on table public.marketplace_account_notices is 'Which warnings a showroom already got, and the days the daily check ran (kind "checked", no showroom).';

alter table public.marketplace_settlements enable row level security;
alter table public.marketplace_settlement_orders enable row level security;
alter table public.marketplace_account_notices enable row level security;
revoke all on public.marketplace_settlements, public.marketplace_settlement_orders, public.marketplace_account_notices from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. The account
-- ---------------------------------------------------------------------------
create function app.marketplace_account_today()
returns date language sql stable set search_path = '' as $$ select (now() at time zone 'Africa/Cairo')::date $$;

-- state: ready (pay it) | waiting (its payday has not come) | held (a return or complaint is open) | owed (the showroom owes it)
--        | buyer (cash the showroom is sending back to the buyer: not a debt yet)
create function app.marketplace_account_items(p_org uuid)
returns table (order_id uuid, order_number text, delivered_at timestamptz, net_egp numeric, taken_egp numeric, amount_egp numeric, state text, pay_on date)
language sql stable security definer set search_path = '' as $$
  with n as (
    select t.order_id, -sum(e.amount_egp) as net, max(t.created_at) filter (where t.kind in ('return', 'refund', 'refused', 'reversal')) as changed_at,
           max(t.created_at) filter (where t.kind = 'return') as back_at
      from public.marketplace_ledger_entries e join public.marketplace_ledger_transactions t on t.id = e.transaction_id
     where e.account = 'seller_payable' and e.seller_organization_id = p_org and t.order_id is not null group by t.order_id),
  a as (
    select o.id, o.order_number, o.delivered_at, n.net, n.changed_at, n.back_at, app.marketplace_order_terms(o) as terms,
           coalesce((app.marketplace_order_share(o) ->> 'cash_by_seller_egp')::numeric, 0) as cash,
           coalesce((select sum(so.amount_egp) from public.marketplace_settlement_orders so join public.marketplace_settlements s on s.id = so.settlement_id
                      where so.order_id = o.id and s.state <> 'refused'), 0) as taken
      from n join public.marketplace_orders o on o.id = n.order_id),
  d as (
    select a.*, a.net - a.taken as amount,
           case when a.back_at is not null and a.cash > 0 and a.net - a.taken < 0
                then (a.back_at at time zone 'Africa/Cairo')::date + (a.terms ->> 'cash_refund_days')::integer end as cash_due,
           case when a.delivered_at is not null then app.marketplace_payday(a.delivered_at, a.terms) end as base,
           case when a.changed_at is not null then app.marketplace_payday(a.changed_at, a.terms || '{"hold_days":0}') end as after_change
      from a),
  p as (
    select d.*, coalesce(d.cash_due, case when d.base is null or (d.changed_at at time zone 'Africa/Cairo')::date >= d.base then d.after_change else d.base end) as pay_day from d)
  select p.id, p.order_number, p.delivered_at, p.net, p.taken, p.amount,
         case when p.amount = 0 then 'settled'
              when p.amount < 0 then case when p.cash_due >= app.marketplace_account_today() and p.terms ->> 'cash_refund_by' = 'seller'
                                           and app.marketplace_order_buyer_held(p.id) > 0 then 'buyer' else 'owed' end
              when app.marketplace_order_open_case(p.id) then 'held'
              when p.pay_day <= app.marketplace_account_today() then 'ready' else 'waiting' end,
         p.pay_day
    from p;
$$;
comment on function app.marketplace_account_items(uuid) is
  'Every order of a showroom with money in the ledger: its net, what settlements took, what is left (+ to the showroom, - from it) and when.';

create function app.marketplace_account_sums(p_org uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with c as (select s.settings as st, (s.settings ->> 'auto_deduct')::boolean as auto from app.marketplace_payment_settings_current() s),
  i as (
    select coalesce(sum(x.amount_egp) filter (where x.state = 'ready'), 0) as ready,
           coalesce(sum(x.amount_egp) filter (where x.state = 'waiting'), 0) as waiting,
           coalesce(sum(x.amount_egp) filter (where x.state = 'held'), 0) as held,
           coalesce(-sum(x.amount_egp) filter (where x.state = 'owed'), 0) as owed,
           coalesce(-sum(x.amount_egp) filter (where x.state = 'owed' and x.pay_on + (c.st ->> 'owed_grace_days')::integer < app.marketplace_account_today()), 0) as late,
           min(x.pay_on) filter (where x.state = 'waiting') as next_pay_on,
           min(x.pay_on) filter (where x.state = 'owed') as owed_on
      from c left join app.marketplace_account_items(p_org) x on true),
  s as (
    select coalesce(sum(z.amount_egp) filter (where z.state = 'pending'), 0) as pending, coalesce(sum(z.amount_egp) filter (where z.state = 'confirmed'), 0) as settled
      from public.marketplace_settlements z where z.seller_organization_id = p_org),
  t as (select case when c.auto then least(i.ready, i.owed) else 0 end as deducted from c, i)
  select jsonb_build_object(
    'ready_egp', i.ready, 'waiting_egp', i.waiting, 'held_egp', i.held, 'owed_egp', i.owed, 'deducted_egp', t.deducted,
    'credit_egp', i.ready + i.waiting + i.held - t.deducted, 'payout_egp', i.ready - t.deducted, 'debt_egp', i.owed - t.deducted, 'pending_egp', s.pending, 'settled_egp', s.settled,
    'next_pay_on', i.next_pay_on, 'debt_due_on', i.owed_on + (c.st ->> 'owed_grace_days')::integer,
    'auto_deduct', c.auto, 'action', c.st ->> 'owed_action',
    -- a receipt under review pauses the date, not the limit; what the showroom is about to earn counts for it
    'breach', case when i.owed + s.pending - case when c.auto then i.ready + i.waiting else 0 end > (c.st ->> 'max_owed_egp')::numeric then 'limit'
                   when i.late > t.deducted then 'late' end)
    from c, i, s, t;
$$;
comment on function app.marketplace_account_sums(uuid) is
  'The sums of a showroom''s account. payout_egp is what Aladdin transfers now, debt_egp what the showroom must transfer; with auto_deduct at most one of them is above zero.';

create or replace function app.marketplace_showroom_stop(p_org uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case when s ->> 'breach' is not null then case s ->> 'action' when 'stop_cash' then 'cash' when 'stop_selling' then 'all' end end
    from app.marketplace_account_sums(p_org) s;
$$;
comment on function app.marketplace_showroom_stop(uuid) is 'null, "cash" or "all" for a showroom that owes Aladdin too much or for too long.';

-- Which orders a transfer covers. Due credits are taken whole; debts oldest first, the last one in part.
create function app.marketplace_account_take(p_org uuid, p_settlement uuid, p_direction text, p_amount numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_auto  boolean := (select (s.settings ->> 'auto_deduct')::boolean from app.marketplace_payment_settings_current() s);
  v_ready numeric := 0;
begin
  if p_direction = 'payout' or v_auto then
    insert into public.marketplace_settlement_orders (settlement_id, order_id, amount_egp)
    select p_settlement, i.order_id, i.amount_egp from app.marketplace_account_items(p_org) i where i.state = 'ready';
    select coalesce(sum(o.amount_egp), 0) into v_ready from public.marketplace_settlement_orders o where o.settlement_id = p_settlement;
  end if;
  insert into public.marketplace_settlement_orders (settlement_id, order_id, amount_egp)
  select p_settlement, x.order_id, -least(-x.amount_egp, l.budget - x.before)
    from (select i.order_id, i.amount_egp, coalesce(sum(-i.amount_egp) over (order by i.pay_on, i.order_id rows between unbounded preceding and 1 preceding), 0) as before
            from app.marketplace_account_items(p_org) i where i.state = 'owed') x,
         (select case when p_direction = 'debt' then v_ready + p_amount when v_auto then v_ready - p_amount else 0 end as budget) l
   where l.budget > x.before;
  if (select coalesce(sum(o.amount_egp), 0) from public.marketplace_settlement_orders o where o.settlement_id = p_settlement)
     <> (case p_direction when 'payout' then p_amount else -p_amount end) then
    raise exception 'mp:amount_changed' using errcode = '23514';
  end if;
end;
$$;

create function app.marketplace_account_lock(p_org uuid)
returns void language sql security definer set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('marketplace_account:' || p_org, 0));
$$;

create function app.marketplace_account_notify(p_org uuid, p_key text, p_subject uuid, p_vars jsonb, p_ar jsonb, p_en jsonb)
returns void language sql security definer set search_path = '' as $$
  select app.notify_from_template(o.user_id, p_org, p_key, 'marketplace_account', p_subject, '/showroom/marketplace/account',
           p_vars || jsonb_build_object('showroom_name', (select g.name from public.organizations g where g.id = p_org)), p_ar, p_en)
    from (select distinct m.user_id from public.memberships m
            join public.membership_capabilities c on c.membership_id = m.id and c.capability_key = 'org.manage'
           where m.organization_id = p_org and m.status = 'active') o;
$$;

create function app.marketplace_settlement_json(p_settlement uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'direction', s.direction, 'amount_egp', s.amount_egp, 'state', s.state, 'reference', s.reference,
      'account_address', s.account_address, 'account_name', s.account_name, 'note', s.note, 'created_at', s.created_at, 'closed_at', s.closed_at,
      'receipt_key', (select p.object_key from public.marketplace_payment_proofs p where p.id = s.proof_id and p.upload_state = 'confirmed'),
      'orders', coalesce((select jsonb_agg(jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'amount_egp', so.amount_egp) order by so.amount_egp desc, o.order_number)
                            from public.marketplace_settlement_orders so join public.marketplace_orders o on o.id = so.order_id where so.settlement_id = s.id), '[]'::jsonb))
    from public.marketplace_settlements s where s.id = p_settlement;
$$;

create function app.marketplace_account_json(p_org uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'organization_id', p_org, 'seller_name', (select g.name from public.organizations g where g.id = p_org),
    'sums', app.marketplace_account_sums(p_org),
    'payout_account', (select jsonb_build_object('address', p.instapay_address, 'name', p.instapay_account_name)
                         from public.marketplace_seller_payment_settings p where p.seller_organization_id = p_org and p.instapay_address is not null and p.instapay_account_name is not null),
    'pending', (select app.marketplace_settlement_json(s.id) from public.marketplace_settlements s where s.seller_organization_id = p_org and s.state = 'pending'),
    'orders', coalesce((select jsonb_agg(jsonb_build_object('order_id', i.order_id, 'order_number', i.order_number, 'delivered_at', i.delivered_at, 'state', i.state,
          'pay_on', i.pay_on, 'net_egp', i.net_egp, 'taken_egp', i.taken_egp, 'amount_egp', i.amount_egp,
          'share', x.share, 'adjust_egp', i.net_egp - coalesce((x.share ->> 'net_egp')::numeric, 0)) order by i.pay_on, i.order_number)
        from app.marketplace_account_items(p_org) i join public.marketplace_orders o on o.id = i.order_id,
             lateral (select case when i.delivered_at is not null then app.marketplace_order_share(o) end as share) x where i.state <> 'settled'), '[]'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- 3. The showroom
-- ---------------------------------------------------------------------------
create function public.marketplace_seller_account(p_organization_id uuid, p_limit integer default 20, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.marketplace_assert_seller_reader(p_organization_id);
  if not app.marketplace_can_manage_orders(p_organization_id) then
    raise exception 'mp:not_permitted' using errcode = '42501';
  end if;
  return app.marketplace_account_json(p_organization_id) || (
    select jsonb_build_object(
      'can_edit', app.has_capability(p_organization_id, 'org.manage'),
      'aladdin_account', case when s.settings ->> 'instapay_address' is not null then jsonb_build_object('address', s.settings ->> 'instapay_address', 'name', s.settings ->> 'instapay_account_name') end,
      'history_total', (select count(*) from public.marketplace_settlements z where z.seller_organization_id = p_organization_id and z.state <> 'pending'),
      'history', coalesce((select jsonb_agg(app.marketplace_settlement_json(h.id) order by h.closed_at desc, h.id) from (
          select z.id, z.closed_at from public.marketplace_settlements z where z.seller_organization_id = p_organization_id and z.state <> 'pending'
           order by z.closed_at desc, z.id limit least(greatest(coalesce(p_limit, 20), 1), 100) offset greatest(coalesce(p_offset, 0), 0)) h), '[]'::jsonb))
    from app.marketplace_payment_settings_current() s);
end;
$$;

-- A suspended showroom still gets its money and still pays what it owes, so these do not ask whether it may sell.
create function app.marketplace_assert_account_owner(p_org uuid)
returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.marketplace_assert_seller_reader(p_org);
  if not app.has_capability(p_org, 'org.manage') then
    raise exception 'mp:not_permitted' using errcode = '42501';
  end if;
  return (select auth.uid());
end;
$$;

create function public.marketplace_seller_payout_account_save(p_organization_id uuid, p_address text, p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := app.marketplace_assert_account_owner(p_organization_id);
  v_addr text := btrim(coalesce(p_address, ''));
  v_name text := btrim(coalesce(p_name, ''));
begin
  if char_length(v_addr) not between 3 and 100 then
    raise exception 'mp:instapay_address_required' using errcode = '23514';
  end if;
  if char_length(v_name) not between 2 and 100 then
    raise exception 'mp:instapay_name_required' using errcode = '23514';
  end if;
  insert into public.marketplace_seller_payment_settings as s (seller_organization_id, instapay_address, instapay_account_name, updated_by)
  values (p_organization_id, v_addr, v_name, v_uid)
  on conflict (seller_organization_id) do update set instapay_address = excluded.instapay_address,
    instapay_account_name = excluded.instapay_account_name, updated_by = excluded.updated_by;
  perform app.marketplace_settings_event(p_organization_id, 'payment', '{"payout_account":true}');
  return public.marketplace_seller_account(p_organization_id);
end;
$$;

create function public.marketplace_seller_debt_receipt_request_upload(p_organization_id uuid, p_content_type text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.marketplace_assert_account_owner(p_organization_id);
  v_id  uuid := gen_random_uuid();
  v_ext text := case p_content_type when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' end;
  v_key text;
begin
  if v_ext is null then
    raise exception 'mp:image_type_invalid' using errcode = '22023';
  end if;
  perform app.marketplace_account_lock(p_organization_id);
  if exists (select 1 from public.marketplace_settlements s where s.seller_organization_id = p_organization_id and s.state = 'pending') then
    raise exception 'mp:receipt_pending' using errcode = '23514';
  end if;
  if (app.marketplace_account_sums(p_organization_id) ->> 'debt_egp')::numeric <= 0 then
    raise exception 'mp:nothing_owed' using errcode = '23514';
  end if;
  if not app.upload_exempt(v_uid, null) and (select count(*) >= 10 from public.marketplace_payment_proofs p
        where p.organization_id = p_organization_id and p.created_at > now() - interval '1 hour') then
    raise exception 'mp:upload_rate_limited' using errcode = 'P0001';
  end if;
  v_key := 'proofs/' || p_organization_id || '/' || v_id || '.' || v_ext;
  insert into public.marketplace_payment_proofs (id, organization_id, object_key, mime_type, created_by, purpose)
  values (v_id, p_organization_id, v_key, p_content_type, v_uid, 'account');
  return jsonb_build_object('proof_id', v_id, 'object_key', v_key);
end;
$$;

-- p_amount is what the showroom transferred: the debt it saw. Less than the debt now is fine; more is not.
create function public.marketplace_seller_debt_receipt_confirm(p_proof_id uuid, p_amount numeric)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  pr    public.marketplace_payment_proofs;
  l     public.media_storage_locations;
  v_id  uuid := gen_random_uuid();
  v_org uuid;
begin
  if v_uid is null then
    raise exception 'mp:auth_required' using errcode = '42501';
  end if;
  select p.organization_id into v_org from public.marketplace_payment_proofs p where p.id = p_proof_id and p.created_by = v_uid and p.purpose = 'account';
  if v_org is null then
    raise exception 'mp:not_found' using errcode = '42501';
  end if;
  perform app.marketplace_assert_account_owner(v_org);
  perform app.marketplace_account_lock(v_org);
  select * into pr from public.marketplace_payment_proofs where id = p_proof_id for update;
  if pr.upload_state = 'confirmed' then
    return public.marketplace_seller_account(v_org);
  end if;
  if pr.upload_state <> 'awaiting_upload' then
    raise exception 'mp:proof_not_expected' using errcode = '23514';
  end if;
  if exists (select 1 from public.marketplace_settlements s where s.seller_organization_id = v_org and s.state = 'pending') then
    raise exception 'mp:receipt_pending' using errcode = '23514';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'mp:invalid_payload' using errcode = '22023';
  end if;
  if p_amount > (app.marketplace_account_sums(v_org) ->> 'debt_egp')::numeric then
    raise exception 'mp:amount_changed' using errcode = '23514';
  end if;
  select * into l from public.media_storage_locations where namespace = 'marketplace' and object_key = pr.object_key and verified_at is not null;
  if not found then
    raise exception 'mp:upload_not_found' using errcode = '23514';
  end if;
  update public.marketplace_payment_proofs set upload_state = 'confirmed', status = 'submitted', byte_size = l.size_bytes, checksum_sha256 = l.sha256 where id = pr.id;
  insert into public.marketplace_settlements (id, seller_organization_id, direction, amount_egp, state, account_address, account_name, proof_id, idempotency_key, created_by)
  select v_id, v_org, 'debt', p_amount, 'pending', s.settings ->> 'instapay_address', s.settings ->> 'instapay_account_name', pr.id, 'debt:' || pr.id, v_uid
    from app.marketplace_payment_settings_current() s;
  perform app.marketplace_account_take(v_org, v_id, 'debt', p_amount);
  perform app.marketplace_notify_admins('marketplace_payouts.manage', 'marketplace.account.debt_receipt', 'marketplace_account', v_id, '/admin/marketplace/accounts',
    jsonb_build_object('showroom_name', (select g.name from public.organizations g where g.id = v_org),
      'vars_ar', jsonb_build_object('amount', app.marketplace_money(p_amount, true)), 'vars_en', jsonb_build_object('amount', app.marketplace_money(p_amount, false))));
  return public.marketplace_seller_account(v_org);
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. The admin
-- ---------------------------------------------------------------------------
create function public.admin_marketplace_accounts(p_tab text default 'pay', p_limit integer default 20, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_limit  integer := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if p_tab is null or p_tab not in ('pay', 'owed', 'done') then
    raise exception 'mp:invalid_payload' using errcode = '22023';
  end if;
  perform app.marketplace_assert_admin_permission('marketplace_payouts.manage');
  return (
    with a as materialized (
      select e.org, app.marketplace_account_sums(e.org) as s
        from (select distinct x.seller_organization_id as org from public.marketplace_ledger_entries x where x.seller_organization_id is not null) e),
    b as (
      select a.org, a.s, (a.s ->> 'ready_egp')::numeric > 0 and (a.s ->> 'debt_egp')::numeric = 0 or not (a.s ->> 'auto_deduct')::boolean and (a.s ->> 'ready_egp')::numeric > 0 as due,
             (a.s ->> 'debt_egp')::numeric > 0 or (a.s ->> 'pending_egp')::numeric > 0 as owes,
             (a.s ->> 'waiting_egp')::numeric + (a.s ->> 'held_egp')::numeric > 0 as later from a),
    l as (select b.org, b.s, case p_tab when 'pay' then b.due else (b.s ->> 'pending_egp')::numeric > 0 end as first from b
           where case p_tab when 'pay' then b.due or b.later when 'owed' then b.owes else false end)
    select jsonb_build_object(
      'counts', jsonb_build_object('pay', (select count(*) from b where b.due), 'owed', (select count(*) from b where b.owes),
        'receipts', (select count(*) from public.marketplace_settlements z where z.state = 'pending')),
      'total', case when p_tab = 'done' then (select count(*) from public.marketplace_settlements z where z.state <> 'pending') else (select count(*) from l) end,
      'accounts', coalesce((select jsonb_agg(app.marketplace_account_json(y.org) order by y.n) from (
          select l.org, row_number() over (order by l.first desc, coalesce(l.s ->> 'debt_due_on', l.s ->> 'next_pay_on'), l.org) as n from l
           order by n limit v_limit offset v_offset) y), '[]'::jsonb),
      'settlements', case when p_tab = 'done' then coalesce((select jsonb_agg(app.marketplace_settlement_json(h.id)
            || jsonb_build_object('seller_name', (select g.name from public.organizations g where g.id = h.seller_organization_id)) order by h.closed_at desc, h.id) from (
          select z.id, z.closed_at, z.seller_organization_id from public.marketplace_settlements z where z.state <> 'pending'
           order by z.closed_at desc, z.id limit v_limit offset v_offset) h), '[]'::jsonb) else '[]'::jsonb end));
end;
$$;

-- The admin transferred p_amount. The second of two admins gets mp:amount_changed: the orders are already taken.
create function public.admin_marketplace_payout(p_organization_id uuid, p_amount numeric, p_reference text, p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := app.marketplace_assert_admin_permission('marketplace_payouts.manage');
  v_ref  text := nullif(btrim(p_reference), '');
  v_old  public.marketplace_settlements;
  v_sums jsonb;
  v_acc  public.marketplace_seller_payment_settings;
  v_id   uuid := gen_random_uuid();
begin
  if p_organization_id is null or p_amount is null or p_amount < 0 or coalesce(char_length(p_key), 0) not between 8 and 100 then
    raise exception 'mp:invalid_payload' using errcode = '22023';
  end if;
  perform app.marketplace_account_lock(p_organization_id);
  select * into v_old from public.marketplace_settlements s where s.idempotency_key = 'payout:' || p_key;
  if found then
    if v_old.seller_organization_id <> p_organization_id or v_old.amount_egp <> p_amount then
      raise exception 'mp:idempotency_conflict' using errcode = '22023';
    end if;
    return app.marketplace_settlement_json(v_old.id);
  end if;
  v_sums := app.marketplace_account_sums(p_organization_id);
  if (v_sums ->> 'ready_egp')::numeric = 0 or (v_sums ->> 'payout_egp')::numeric <> p_amount
     or p_amount = 0 and (v_sums ->> 'debt_egp')::numeric > 0 then
    raise exception 'mp:amount_changed' using errcode = '23514';
  end if;
  if p_amount > 0 then
    select * into v_acc from public.marketplace_seller_payment_settings s where s.seller_organization_id = p_organization_id;
    if v_acc.instapay_address is null or v_acc.instapay_account_name is null then
      raise exception 'mp:payout_account_missing' using errcode = '23514';
    end if;
    if v_ref is null or char_length(v_ref) not between 3 and 200 then
      raise exception 'mp:reference_required' using errcode = '23514';
    end if;
  else
    v_ref := null;
  end if;
  insert into public.marketplace_settlements (id, seller_organization_id, direction, amount_egp, state, reference, account_address, account_name, idempotency_key, created_by, closed_by, closed_at)
  values (v_id, p_organization_id, 'payout', p_amount, 'confirmed', v_ref, v_acc.instapay_address, v_acc.instapay_account_name, 'payout:' || p_key, v_uid, v_uid, now());
  perform app.marketplace_account_take(p_organization_id, v_id, 'payout', p_amount);
  perform app.marketplace_money_post('payout', null, 'payout:' || v_id, jsonb_build_array(
    jsonb_build_object('account', 'seller_payable', 'seller', p_organization_id, 'amount', p_amount),
    jsonb_build_object('account', 'platform_cash', 'amount', -p_amount)), v_uid, v_ref);
  if p_amount > 0 then
    perform app.marketplace_account_notify(p_organization_id, 'marketplace.account.payout_sent', v_id, jsonb_build_object('message', v_ref),
      jsonb_build_object('amount', app.marketplace_money(p_amount, true)), jsonb_build_object('amount', app.marketplace_money(p_amount, false)));
  end if;
  return app.marketplace_settlement_json(v_id);
end;
$$;

create function public.admin_marketplace_debt_review(p_settlement_id uuid, p_received boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := app.marketplace_assert_admin_permission('marketplace_payouts.manage');
  v_state text := case when p_received then 'confirmed' else 'refused' end;
  v_note  text := nullif(btrim(p_note), '');
  s       public.marketplace_settlements;
begin
  if p_received is null or char_length(v_note) > 300 then
    raise exception 'mp:invalid_payload' using errcode = '22023';
  end if;
  select * into s from public.marketplace_settlements z where z.id = p_settlement_id and z.direction = 'debt';
  if not found then
    raise exception 'mp:not_found' using errcode = '42501';
  end if;
  perform app.marketplace_account_lock(s.seller_organization_id);
  select * into s from public.marketplace_settlements z where z.id = p_settlement_id for update;
  if s.state <> 'pending' then
    if s.state <> v_state then
      raise exception 'mp:invalid_transition' using errcode = '23514';
    end if;
    return app.marketplace_settlement_json(s.id);
  end if;
  update public.marketplace_settlements set state = v_state, note = v_note, closed_by = v_uid, closed_at = now() where id = s.id;
  update public.marketplace_payment_proofs set status = case when p_received then 'accepted' else 'rejected' end, reviewed_by = v_uid, reviewed_at = now(), review_note = v_note where id = s.proof_id;
  if p_received then
    perform app.marketplace_money_post('debt', null, 'debt:' || s.id, jsonb_build_array(
      jsonb_build_object('account', 'platform_cash', 'amount', s.amount_egp),
      jsonb_build_object('account', 'seller_payable', 'seller', s.seller_organization_id, 'amount', -s.amount_egp)), v_uid, null);
  end if;
  perform app.marketplace_account_notify(s.seller_organization_id, case when p_received then 'marketplace.account.debt_confirmed' else 'marketplace.account.debt_refused' end, s.id, '{}',
    jsonb_build_object('amount', app.marketplace_money(s.amount_egp, true)), jsonb_build_object('amount', app.marketplace_money(s.amount_egp, false)));
  return app.marketplace_settlement_json(s.id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. The daily check
-- ---------------------------------------------------------------------------
-- Once a day: a reminder two days before the last date, and a warning the day the limit or the date is passed.
create function app.marketplace_account_daily()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_today date := app.marketplace_account_today();
  v_sent  integer := 0;
  v_due   date;
  v_kind  text;
  v_day   date;
  v_debt  numeric;
  r       record;
begin
  insert into public.marketplace_account_notices (seller_organization_id, kind, on_date) values (null, 'checked', v_today) on conflict do nothing;
  if not found then
    return 0;
  end if;
  for r in select e.org, app.marketplace_account_sums(e.org) as s
             from (select distinct x.seller_organization_id as org from public.marketplace_ledger_entries x where x.seller_organization_id is not null) e loop
    v_debt := (r.s ->> 'debt_egp')::numeric;
    continue when v_debt <= 0;
    v_due := (r.s ->> 'debt_due_on')::date;
    v_kind := case when r.s ->> 'breach' is not null then 'late' when v_due - v_today between 0 and 2 then 'due_soon' end;
    continue when v_kind is null;
    v_day := v_due;                          -- one warning per date, however many days pass
    insert into public.marketplace_account_notices (seller_organization_id, kind, on_date) values (r.org, v_kind, v_day) on conflict do nothing;
    continue when not found;
    perform app.marketplace_account_notify(r.org, 'marketplace.account.debt_' || case v_kind when 'late' then 'late' else 'due' end, r.org, '{}',
      jsonb_build_object('amount', app.marketplace_money(v_debt, true), 'message', case when v_kind = 'due_soon' then to_char(v_due, 'YYYY-MM-DD')
        else case r.s ->> 'action' when 'stop_cash' then 'توقف الدفع كاش عندك حتى يصل المبلغ.' when 'stop_selling' then 'توقفت الطلبات الجديدة عندك حتى يصل المبلغ.' else 'حوّله في أقرب وقت.' end end),
      jsonb_build_object('amount', app.marketplace_money(v_debt, false), 'message', case when v_kind = 'due_soon' then to_char(v_due, 'YYYY-MM-DD')
        else case r.s ->> 'action' when 'stop_cash' then 'Cash payment is off for your showroom until it arrives.' when 'stop_selling' then 'New orders are off for your showroom until it arrives.' else 'Please transfer it as soon as you can.' end end));
    v_sent := v_sent + 1;
  end loop;
  return v_sent;
end;
$$;
comment on function app.marketplace_account_daily() is 'Warns showrooms about what they owe. Runs once per Cairo day, whichever call of the timers comes first.';

select pg_temp.patch_central_accounts('public.marketplace_timers_run(integer, timestamp with time zone)',
  E'  return jsonb_build_object(''processed'',',
  E'  begin\n    perform app.marketplace_account_daily();\n  exception when others then\n    v_errors := v_errors + 1;\n  end;\n  return jsonb_build_object(''processed'',');

-- ---------------------------------------------------------------------------
-- 6. The receipt image
-- ---------------------------------------------------------------------------
create function app.marketplace_account_receipt_can_read(p_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.marketplace_payment_proofs p where p.object_key = p_key and p.organization_id is not null and p.upload_state = 'confirmed'
                  and (app.has_admin_permission('marketplace_payouts.manage') or app.is_org_member(p.organization_id) and app.has_capability(p.organization_id, 'org.manage')));
$$;
select pg_temp.patch_central_accounts('app.marketplace_media_can_read(text)', E'  or app.marketplace_receipt_admin_can_read(p_key)\n',
  E'  or app.marketplace_receipt_admin_can_read(p_key)\n  or app.marketplace_account_receipt_can_read(p_key)\n');
-- the cleanup deletes receipts that belong to no order after a day; these belong to an organization
select pg_temp.patch_central_accounts('app.marketplace_media_cleanup_rows()', E'or (pr.order_id is null and pr.created_at', E'or (pr.order_id is null and pr.organization_id is null and pr.created_at');
select pg_temp.patch_central_accounts('app.marketplace_media_retire(text, uuid)', E'or (order_id is null and created_at', E'or (order_id is null and organization_id is null and created_at');

-- ---------------------------------------------------------------------------
-- 7. Notifications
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
  array['marketplace.account.payout_sent', 'marketplace.account.debt_receipt', 'marketplace.account.debt_confirmed',
        'marketplace.account.debt_refused', 'marketplace.account.debt_due', 'marketplace.account.debt_late']);
insert into public.notification_templates
  (key, event_type, variables, default_title_ar, default_body_ar, default_title_en, default_body_en) values
  ('marketplace.account.payout_sent', 'marketplace.account.payout_sent', array['showroom_name', 'amount', 'message'],
   'حوّلنا مستحقاتك', 'حوّلنا {amount} إلى حساب {showroom_name}. رقم التحويل: {message}',
   'We sent your payout', 'We transferred {amount} to the account of {showroom_name}. Transfer reference: {message}'),
  ('marketplace.account.debt_receipt', 'marketplace.account.debt_receipt', array['showroom_name', 'amount'],
   'إيصال من معرض ينتظر المراجعة', 'رفع {showroom_name} إيصال تحويل بقيمة {amount}. تأكد أن المبلغ وصل إلى حساب علاء الدين.',
   'A showroom receipt is waiting for review', '{showroom_name} uploaded a transfer receipt of {amount}. Check that the money reached Aladdin''s account.'),
  ('marketplace.account.debt_confirmed', 'marketplace.account.debt_confirmed', array['showroom_name', 'amount'],
   'وصل تحويلك', 'تأكدنا من وصول {amount} من {showroom_name}. شكرًا لك.',
   'Your transfer arrived', 'We confirmed that {amount} arrived from {showroom_name}. Thank you.'),
  ('marketplace.account.debt_refused', 'marketplace.account.debt_refused', array['showroom_name', 'amount'],
   'لم يصلنا تحويلك', 'لم نجد تحويل {amount} من {showroom_name} في حسابنا. تأكد من التحويل، ثم ارفع إيصال جديد من صفحة حسابي.',
   'Your transfer did not arrive', 'We did not find a transfer of {amount} from {showroom_name} in our account. Check it, then upload a new receipt from My account.'),
  ('marketplace.account.debt_due', 'marketplace.account.debt_due', array['showroom_name', 'amount', 'message'],
   'اقترب موعد السداد', 'على {showroom_name} مبلغ {amount} لعلاء الدين. آخر موعد للتحويل: {message}',
   'A payment is due soon', '{showroom_name} owes Aladdin {amount}. Last day to transfer it: {message}'),
  ('marketplace.account.debt_late', 'marketplace.account.debt_late', array['showroom_name', 'amount', 'message'],
   'مبلغ متأخر عليك', 'على {showroom_name} مبلغ {amount} لعلاء الدين. {message}',
   'You have an overdue amount', '{showroom_name} owes Aladdin {amount}. {message}')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 8. Who may call what
-- ---------------------------------------------------------------------------
revoke all on function app.marketplace_account_today(), app.marketplace_account_items(uuid), app.marketplace_account_sums(uuid),
  app.marketplace_showroom_stop(uuid), app.marketplace_account_take(uuid, uuid, text, numeric), app.marketplace_account_lock(uuid),
  app.marketplace_account_notify(uuid, text, uuid, jsonb, jsonb, jsonb), app.marketplace_settlement_json(uuid), app.marketplace_account_json(uuid),
  app.marketplace_assert_account_owner(uuid), app.marketplace_account_daily(), app.marketplace_account_receipt_can_read(text)
  from public, anon, authenticated, service_role;
revoke all on function public.marketplace_seller_account(uuid, integer, integer), public.marketplace_seller_payout_account_save(uuid, text, text),
  public.marketplace_seller_debt_receipt_request_upload(uuid, text), public.marketplace_seller_debt_receipt_confirm(uuid, numeric),
  public.admin_marketplace_accounts(text, integer, integer), public.admin_marketplace_payout(uuid, numeric, text, text),
  public.admin_marketplace_debt_review(uuid, boolean, text) from public, anon, service_role;
grant execute on function public.marketplace_seller_account(uuid, integer, integer), public.marketplace_seller_payout_account_save(uuid, text, text),
  public.marketplace_seller_debt_receipt_request_upload(uuid, text), public.marketplace_seller_debt_receipt_confirm(uuid, numeric),
  public.admin_marketplace_accounts(text, integer, integer), public.admin_marketplace_payout(uuid, numeric, text, text),
  public.admin_marketplace_debt_review(uuid, boolean, text) to authenticated;
