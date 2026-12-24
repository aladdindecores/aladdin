-- Marketplace payments foundation (ADR-0046, stage 1): versioned settings and an append-only ledger.
--
-- WHAT
--   1. Permissions marketplace_payments.view (Administrator and higher) and .manage (Super Admin).
--   2. marketplace_payment_settings_versions: every save is a new numbered, immutable version with a reason.
--   3. marketplace_ledger_transactions / _entries: double entry. Every transaction sums to zero and is never edited;
--      a mistake is corrected by a reversal.
--
-- NOTHING USES THEM YET. Checkout, orders and seller pages are unchanged; later stages read the settings and post to
-- the ledger from their own SECURITY DEFINER functions.
--
-- THE GATE is the database: no client role holds a grant on any table here, and the ledger functions are closed to
-- every client role, service_role included.

-- ---------------------------------------------------------------------------
-- 1. Permissions
-- ---------------------------------------------------------------------------
insert into public.admin_permissions (key, resource, action, description, sort_order) values
  ('marketplace_payments.view', 'marketplace_payments', 'view',
   'See the Marketplace payment settings and their history (Administrator and higher).', 118),
  ('marketplace_payments.manage', 'marketplace_payments', 'manage',
   'Change the Marketplace payment settings (Super Admin only).', 119)
on conflict (key) do nothing;

insert into public.admin_role_permissions (role_id, permission_key, is_locked)
select r.id, p.key, true
  from public.admin_roles r
 cross join (values ('marketplace_payments.view'), ('marketplace_payments.manage')) as p(key)
 where r.key = 'super_admin'
on conflict (role_id, permission_key) do nothing;

insert into public.admin_role_permissions (role_id, permission_key, is_locked)
select r.id, 'marketplace_payments.view', true
  from public.admin_roles r
 where r.key = 'administrator'
on conflict (role_id, permission_key) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Settings
-- ---------------------------------------------------------------------------
create table public.marketplace_payment_settings_versions (
  version    integer     primary key,
  settings   jsonb       not null,
  reason     text        not null,
  created_by uuid,
  created_at timestamptz not null default now(),
  constraint ck_mp_payment_settings_version check (version >= 1),
  constraint ck_mp_payment_settings_reason check (char_length(btrim(reason)) between 3 and 500)
);
comment on table public.marketplace_payment_settings_versions is
  'Marketplace payment rules, one immutable row per save; the highest version is in force. created_by carries no foreign key: audit outlives accounts.';

create trigger marketplace_payment_settings_append_only
  before update or delete on public.marketplace_payment_settings_versions
  for each row execute function app.site_content_append_only();
alter table public.marketplace_payment_settings_versions enable row level security;
revoke all on public.marketplace_payment_settings_versions from public, anon, authenticated, service_role;

-- Exactly the nineteen known keys, each with its type and limits. The same rules are in
-- frontend/src/lib/marketplace/payment-settings.ts: change both together.
create or replace function app.marketplace_payment_settings_check(p jsonb)
returns void language plpgsql immutable set search_path = '' as $$
declare
  c_rules constant jsonb := '{
    "commission_percent": {"min": 0, "max": 50, "scale": 2},
    "hold_days":          {"min": 0, "max": 60, "scale": 0},
    "payout_cycle":       {"in": ["daily", "weekly_thursday", "twice_monthly", "monthly"]},
    "self_delivery":      {"in": ["none", "approved", "all"]},
    "auto_deduct":        {"bool": true},
    "max_owed_egp":       {"min": 0, "max": 100000, "scale": 0},
    "owed_grace_days":    {"min": 0, "max": 60, "scale": 0},
    "owed_action":        {"in": ["stop_cash", "stop_selling", "notice"]},
    "cash_refund_by":     {"in": ["aladdin", "seller"]},
    "cash_refund_days":   {"min": 1, "max": 14, "scale": 0},
    "deposit_enabled":    {"bool": true},
    "deposit_percent":    {"min": 5, "max": 90, "scale": 0},
    "pickup_enabled":     {"bool": true},
    "change_mind_deduct": {"in": ["both", "return_only", "none"]},
    "change_mind_bearer": {"in": ["carrier", "seller", "aladdin"]},
    "refused_bearer":     {"in": ["carrier", "seller", "aladdin"]},
    "refused_cash_limit": {"min": 0, "max": 10, "scale": 0},
    "defect_bearer":      {"in": ["carrier", "seller", "aladdin"]},
    "damage_bearer":      {"in": ["carrier", "seller", "aladdin"]}
  }';
  v_key   text;
  v_rule  jsonb;
  v_value jsonb;
  v_ok    boolean;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'invalid payment settings: document' using errcode = '22023';
  end if;
  select k into v_key from jsonb_object_keys(p) k where not c_rules ? k order by k limit 1;
  if v_key is not null then
    raise exception 'invalid payment settings: %', v_key using errcode = '22023';
  end if;
  for v_key, v_rule in select key, value from jsonb_each(c_rules) order by key loop
    v_value := p -> v_key;
    v_ok := false;
    if v_rule ? 'bool' then
      v_ok := coalesce(jsonb_typeof(v_value) = 'boolean', false);
    elsif v_rule ? 'in' then
      v_ok := coalesce(jsonb_typeof(v_value) = 'string' and v_rule -> 'in' @> v_value, false);
    elsif jsonb_typeof(v_value) = 'number' then
      -- cast only once the type is known, so a wrong type is a named error and not a cast error
      v_ok := (v_value #>> '{}')::numeric between (v_rule ->> 'min')::numeric and (v_rule ->> 'max')::numeric
              and (v_value #>> '{}')::numeric = round((v_value #>> '{}')::numeric, (v_rule ->> 'scale')::integer);
    end if;
    if not v_ok then
      raise exception 'invalid payment settings: %', v_key using errcode = '22023';
    end if;
  end loop;
end;
$$;

create or replace function app.marketplace_payment_settings_current()
returns public.marketplace_payment_settings_versions language sql stable security definer set search_path = '' as $$
  select v from public.marketplace_payment_settings_versions v order by v.version desc limit 1;
$$;
comment on function app.marketplace_payment_settings_current() is
  'The settings in force. An order must keep the version it was placed with, never re-read this afterwards.';

create or replace function public.admin_marketplace_payment_settings()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_current public.marketplace_payment_settings_versions%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if not (app.has_admin_permission('marketplace_payments.view') or app.has_admin_permission('marketplace_payments.manage')) then
    raise exception 'permission marketplace_payments.view is required' using errcode = '42501';
  end if;
  select * into v_current from app.marketplace_payment_settings_current();
  return jsonb_build_object(
    'version', v_current.version,
    'settings', v_current.settings,
    'history', coalesce((
      select jsonb_agg(jsonb_build_object(
               'version', x.version, 'at', x.created_at, 'reason', x.reason,
               'actor_name', (select coalesce(pr.display_name, pr.display_name_en, pr.display_name_ar)
                                from public.profiles pr where pr.user_id = x.created_by limit 1),
               'changes', coalesce((
                 select jsonb_agg(jsonb_build_object('key', e.key, 'from', b.settings -> e.key, 'to', e.value) order by e.key)
                   from public.marketplace_payment_settings_versions b
                  cross join lateral jsonb_each(x.settings) e
                  where b.version = x.version - 1 and b.settings -> e.key is distinct from e.value), '[]'::jsonb))
             order by x.version desc)
        from (select v.* from public.marketplace_payment_settings_versions v order by v.version desc limit 50) x), '[]'::jsonb));
end;
$$;

create or replace function public.admin_marketplace_payment_settings_save(p_settings jsonb, p_expected_version integer, p_reason text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_actor   uuid := (select auth.uid());
  v_reason  text;
  v_current public.marketplace_payment_settings_versions%rowtype;
begin
  if v_actor is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if not app.has_admin_permission('marketplace_payments.manage') then
    raise exception 'permission marketplace_payments.manage is required' using errcode = '42501';
  end if;
  v_reason := app.site_content_reason(p_reason);
  -- one save at a time: the second waits here, then finds a newer version than the one it was based on
  perform pg_advisory_xact_lock(hashtext('marketplace_payment_settings'));
  select * into v_current from public.marketplace_payment_settings_versions v order by v.version desc limit 1;
  if p_expected_version is distinct from v_current.version then
    raise exception 'stale settings' using errcode = '22023';
  end if;
  perform app.marketplace_payment_settings_check(p_settings);
  if p_settings = v_current.settings then
    raise exception 'no changes' using errcode = '22023';
  end if;
  insert into public.marketplace_payment_settings_versions (version, settings, reason, created_by)
  values (v_current.version + 1, p_settings, v_reason, v_actor);
  return v_current.version + 1;
end;
$$;

revoke all on function app.marketplace_payment_settings_check(jsonb), app.marketplace_payment_settings_current(),
  public.admin_marketplace_payment_settings(), public.admin_marketplace_payment_settings_save(jsonb, integer, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_marketplace_payment_settings(),
  public.admin_marketplace_payment_settings_save(jsonb, integer, text) to authenticated;

-- The commission is the owner's example, not a decided rate: it is changed on the page before launch.
do $seed$
declare
  v_start constant jsonb := '{
    "commission_percent": 5, "hold_days": 14, "payout_cycle": "weekly_thursday", "self_delivery": "approved",
    "auto_deduct": true, "max_owed_egp": 2000, "owed_grace_days": 7, "owed_action": "stop_cash",
    "cash_refund_by": "aladdin", "cash_refund_days": 3, "deposit_enabled": true, "deposit_percent": 30,
    "pickup_enabled": true, "change_mind_deduct": "both", "change_mind_bearer": "carrier", "refused_bearer": "carrier",
    "refused_cash_limit": 2, "defect_bearer": "seller", "damage_bearer": "carrier"
  }';
begin
  perform app.marketplace_payment_settings_check(v_start);
  insert into public.marketplace_payment_settings_versions (version, settings, reason) values (1, v_start, 'Start values');
end;
$seed$;

-- ---------------------------------------------------------------------------
-- 3. Ledger (docs/database/marketplace-ledger.md)
-- ---------------------------------------------------------------------------
create table public.marketplace_ledger_transactions (
  id              uuid        primary key default gen_random_uuid(),
  kind            text        not null,
  order_id        uuid        references public.marketplace_orders (id) on delete restrict,
  idempotency_key text        not null,
  request_hash    text        not null,
  reverses_id     uuid        references public.marketplace_ledger_transactions (id) on delete restrict,
  actor_user_id   uuid,
  note            text,
  created_at      timestamptz not null default now(),
  constraint uq_mp_ledger_key unique (idempotency_key),
  constraint uq_mp_ledger_reverses unique (reverses_id),
  constraint ck_mp_ledger_kind check (kind ~ '^[a-z][a-z_]{2,59}$'),
  constraint ck_mp_ledger_key check (char_length(idempotency_key) between 3 and 200),
  constraint ck_mp_ledger_note check (note is null or char_length(note) <= 500)
);
comment on table public.marketplace_ledger_transactions is
  'One movement of Marketplace money. Written only by app.marketplace_ledger_post / _reverse; never edited. actor_user_id carries no foreign key: audit outlives accounts.';
create index ix_mp_ledger_transactions_order on public.marketplace_ledger_transactions (order_id) where order_id is not null;

create table public.marketplace_ledger_entries (
  id                     bigint        generated always as identity primary key,
  transaction_id         uuid          not null references public.marketplace_ledger_transactions (id) on delete restrict,
  account                text          not null,
  seller_organization_id uuid          references public.organizations (id) on delete restrict,
  courier_user_id        uuid,
  amount_egp             numeric(14,2) not null,
  constraint ck_mp_ledger_account check (account in ('platform_cash', 'courier_cash', 'buyer_held', 'seller_payable',
    'commission_income', 'delivery_income', 'shipping_cost')),
  constraint ck_mp_ledger_seller check ((account = 'seller_payable') = (seller_organization_id is not null)),
  constraint ck_mp_ledger_courier check ((account = 'courier_cash') = (courier_user_id is not null)),
  constraint ck_mp_ledger_amount check (amount_egp <> 0)
);
comment on column public.marketplace_ledger_entries.amount_egp is
  'Positive is a debit (money held or a cost grows), negative a credit (a debt or income grows). A transaction sums to zero.';
create index ix_mp_ledger_entries_transaction on public.marketplace_ledger_entries (transaction_id);
create index ix_mp_ledger_entries_seller on public.marketplace_ledger_entries (seller_organization_id) where seller_organization_id is not null;
create index ix_mp_ledger_entries_courier on public.marketplace_ledger_entries (courier_user_id) where courier_user_id is not null;

create trigger marketplace_ledger_transactions_append_only
  before update or delete on public.marketplace_ledger_transactions
  for each row execute function app.site_content_append_only();
create trigger marketplace_ledger_entries_append_only
  before update or delete on public.marketplace_ledger_entries
  for each row execute function app.site_content_append_only();
alter table public.marketplace_ledger_transactions enable row level security;
alter table public.marketplace_ledger_entries enable row level security;
revoke all on public.marketplace_ledger_transactions, public.marketplace_ledger_entries from public, anon, authenticated, service_role;

create or replace function app.marketplace_ledger_post(p_kind text, p_order_id uuid, p_key text, p_entries jsonb,
                                                       p_actor uuid default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_hash text;
  v_id   uuid;
  v_old  public.marketplace_ledger_transactions%rowtype;
  v_line jsonb;
  v_sum  numeric := 0;
  v_acc  text;
begin
  if p_entries is null or jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) < 2 then
    raise exception 'mp:ledger_entry_invalid' using errcode = '22023';
  end if;
  for v_line in select value from jsonb_array_elements(p_entries) loop
    v_acc := v_line ->> 'account';
    if not coalesce(
         jsonb_typeof(v_line) = 'object'
         and v_acc in ('platform_cash', 'courier_cash', 'buyer_held', 'seller_payable', 'commission_income', 'delivery_income', 'shipping_cost')
         and jsonb_typeof(v_line -> 'amount') = 'number'
         and (v_acc = 'seller_payable') = (v_line ->> 'seller' is not null)
         and (v_acc = 'courier_cash') = (v_line ->> 'courier' is not null)
         and coalesce(v_line ->> 'seller', v_line ->> 'courier', '00000000-0000-0000-0000-000000000000') ~ c_uuid
         and (v_acc <> 'buyer_held' or p_order_id is not null), false) then
      raise exception 'mp:ledger_entry_invalid' using errcode = '22023';
    end if;
    if (v_line ->> 'amount')::numeric = 0 or (v_line ->> 'amount')::numeric <> round((v_line ->> 'amount')::numeric, 2) then
      raise exception 'mp:ledger_entry_invalid' using errcode = '22023';
    end if;
    v_sum := v_sum + (v_line ->> 'amount')::numeric;
  end loop;
  if v_sum <> 0 then
    raise exception 'mp:ledger_unbalanced' using errcode = '22023';
  end if;

  -- amounts are hashed without trailing zeros: 2940 and 2940.00 are the same request
  select md5(jsonb_build_array(p_kind, p_order_id,
           jsonb_agg(e.v || jsonb_build_object('amount', trim_scale((e.v ->> 'amount')::numeric)) order by e.n))::text)
    into v_hash
    from jsonb_array_elements(p_entries) with ordinality e(v, n);

  -- a second call with the same key waits for the first, then finds its row
  insert into public.marketplace_ledger_transactions (kind, order_id, idempotency_key, request_hash, actor_user_id, note)
  values (p_kind, p_order_id, p_key, v_hash, p_actor, p_note)
  on conflict (idempotency_key) do nothing
  returning id into v_id;
  if v_id is null then
    select * into v_old from public.marketplace_ledger_transactions t where t.idempotency_key = p_key;
    if v_old.request_hash is distinct from v_hash then
      raise exception 'mp:ledger_key_conflict' using errcode = '22023';
    end if;
    return v_old.id;
  end if;

  insert into public.marketplace_ledger_entries (transaction_id, account, seller_organization_id, courier_user_id, amount_egp)
  select v_id, e.v ->> 'account', (e.v ->> 'seller')::uuid, (e.v ->> 'courier')::uuid, (e.v ->> 'amount')::numeric
    from jsonb_array_elements(p_entries) with ordinality e(v, n) order by e.n;
  return v_id;
end;
$$;

create or replace function app.marketplace_ledger_reverse(p_transaction_id uuid, p_key text, p_actor uuid, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_hash text := md5(jsonb_build_array('reversal', p_transaction_id)::text);
  v_orig public.marketplace_ledger_transactions%rowtype;
  v_old  public.marketplace_ledger_transactions%rowtype;
  v_id   uuid;
begin
  select * into v_orig from public.marketplace_ledger_transactions t where t.id = p_transaction_id for update;
  if not found then
    raise exception 'mp:ledger_not_found' using errcode = '22023';
  end if;
  select * into v_old from public.marketplace_ledger_transactions t where t.idempotency_key = p_key;
  if found then
    if v_old.request_hash is distinct from v_hash then
      raise exception 'mp:ledger_key_conflict' using errcode = '22023';
    end if;
    return v_old.id;
  end if;
  if v_orig.reverses_id is not null then
    raise exception 'mp:ledger_not_reversible' using errcode = '22023';
  end if;
  if exists (select 1 from public.marketplace_ledger_transactions t where t.reverses_id = v_orig.id) then
    raise exception 'mp:ledger_already_reversed' using errcode = '22023';
  end if;
  insert into public.marketplace_ledger_transactions (kind, order_id, idempotency_key, request_hash, reverses_id, actor_user_id, note)
  values ('reversal', v_orig.order_id, p_key, v_hash, v_orig.id, p_actor, p_note)
  returning id into v_id;
  insert into public.marketplace_ledger_entries (transaction_id, account, seller_organization_id, courier_user_id, amount_egp)
  select v_id, e.account, e.seller_organization_id, e.courier_user_id, -e.amount_egp
    from public.marketplace_ledger_entries e where e.transaction_id = v_orig.id order by e.id;
  return v_id;
end;
$$;

create or replace function app.marketplace_ledger_seller_balance(p_organization_id uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(-sum(e.amount_egp), 0) from public.marketplace_ledger_entries e where e.seller_organization_id = p_organization_id;
$$;
comment on function app.marketplace_ledger_seller_balance(uuid) is 'Positive: Aladdin owes the showroom. Negative: the showroom owes Aladdin.';

create or replace function app.marketplace_ledger_courier_cash(p_user_id uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(e.amount_egp), 0) from public.marketplace_ledger_entries e where e.courier_user_id = p_user_id;
$$;
comment on function app.marketplace_ledger_courier_cash(uuid) is 'Cash the courier collected and has not handed over.';

revoke all on function app.marketplace_ledger_post(text, uuid, text, jsonb, uuid, text), app.marketplace_ledger_reverse(uuid, text, uuid, text),
  app.marketplace_ledger_seller_balance(uuid), app.marketplace_ledger_courier_cash(uuid)
  from public, anon, authenticated, service_role;
