-- ===========================================================================
-- The organization types behind the Engineer and Contractor accounts take the
-- account's own names (ADR-0045, "Deferred: organization type names").
--
--   organization_type  design_office       -> engineer
--   organization_type  contractor_company  -> contractor
--
-- WHY. The public Engineer account's business workspace was stored as
-- `design_office` and the Contractor account's as `contractor_company`, so every
-- reader needed a translation table (org type -> account -> module). Each of the
-- six business modules now maps one-to-one to an organization type of the same
-- name (/showroom is the one exception: its type is showroom_dealer).
--
-- WHAT CHANGES, AND WHAT DOES NOT.
--   * ALTER TYPE ... RENAME VALUE keeps the type's OID, so every column, DEFAULT,
--     CHECK constraint, RLS policy and index predicate that holds the label as an
--     ENUM constant follows the rename by itself. No row is rewritten.
--   * Text is a different matter. A literal inside a function body (plpgsql / SQL
--     bodies are bound lazily), a CHECK over a TEXT column, and a value stored in
--     a TEXT column do NOT follow. They are rewritten below, in this order:
--       1. the enum labels,
--       2. function bodies in public/app (same technique as
--          20261015090022 step 2e-bis: pg_get_functiondef + CREATE OR REPLACE,
--          which keeps grants, owner and comment),
--       3. TEXT values: the offer audience catalogue, offer targets, and every
--          text column named like an organization type / audience,
--       4. CHECK constraints over TEXT columns (drop, re-add rewritten),
--       5. a guard that refuses to commit if any old literal is still reachable
--          from a function, constraint, policy, view, index or trigger.
--   * Identifiers are NOT renamed (app.guard_contractor_company_assignment,
--     app.may_hold_contractor_company, the trigger organizations_contractor_company_guard):
--     renaming a function would change the permission contract. Only quoted
--     literals ('design_office', 'contractor_company') are rewritten.
--
-- Idempotent: a second run finds no old label (the rename is guarded) and no
-- function, constraint or text value that still names one.
-- Recovery: scripts/hosted-db/forward-fix/org-type-engineer-contractor-restore-previous.sql.
-- migration-policy: destructive-reviewed - the old labels are not a compatible expand step: the same release renames every use in the frontend, and the owner applies the migration and promotes that frontend together (plan: docs/operations/ORG_TYPE_ENGINEER_CONTRACTOR_PLAN_20261215.md); forward-fix restores the labels
-- ===========================================================================

-- 0. What was there before ------------------------------------------------------
-- The previous text of every function and constraint this migration rewrites, and
-- a count for every text value it moves, so the forward-fix can restore them
-- exactly (a reverse string replace could not: 'engineer' also names the persona).
create table if not exists app.org_type_rename_log (
  kind   text not null check (kind in ('function', 'constraint', 'text_values')),
  object text not null,
  before text not null,
  primary key (kind, object)
);
comment on table app.org_type_rename_log is
  'Before-image of the design_office/contractor_company -> engineer/contractor rename (migration 20261215100001): function and constraint text, and the number of text values moved. Read only by the forward-fix; safe to drop in a later migration once the rename is final.';
alter table app.org_type_rename_log enable row level security;
revoke all on app.org_type_rename_log from public, anon, authenticated, service_role;

-- 1. The enum labels ---------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_enum e where e.enumtypid = 'public.organization_type'::regtype and e.enumlabel = 'design_office') then
    if exists (select 1 from pg_enum e where e.enumtypid = 'public.organization_type'::regtype and e.enumlabel = 'engineer') then
      raise exception 'organization_type already has both design_office and engineer';
    end if;
    alter type public.organization_type rename value 'design_office' to 'engineer';
  end if;
  if exists (select 1 from pg_enum e where e.enumtypid = 'public.organization_type'::regtype and e.enumlabel = 'contractor_company') then
    if exists (select 1 from pg_enum e where e.enumtypid = 'public.organization_type'::regtype and e.enumlabel = 'contractor') then
      raise exception 'organization_type already has both contractor_company and contractor';
    end if;
    alter type public.organization_type rename value 'contractor_company' to 'contractor';
  end if;
end $$;

-- 2. Function bodies ---------------------------------------------------------
-- Only the quoted literal is replaced, so `''design_office''` inside dynamic SQL
-- becomes `''engineer''` and an identifier such as guard_contractor_company_* is
-- left alone. CREATE OR REPLACE keeps grants, owner, comment and proconfig.
do $$
declare
  fn    record;
  v_def text;
begin
  for fn in
    select p.oid::regprocedure::text as sig, pg_get_functiondef(p.oid) as def
      from pg_proc p
     where p.pronamespace in ('public'::regnamespace, 'app'::regnamespace)
       and p.prokind = 'f'
       and p.prosrc ~ '''(design_office|contractor_company)'''
  loop
    v_def := replace(replace(fn.def, '''design_office''', '''engineer'''), '''contractor_company''', '''contractor''');
    insert into app.org_type_rename_log values ('function', fn.sig, fn.def) on conflict do nothing;
    if v_def = fn.def then
      raise exception 'function % names an old organization type outside a quoted literal pattern this migration rewrites', fn.sig;
    end if;
    execute v_def;
  end loop;
end $$;

-- 3. Text values ---------------------------------------------------------------
-- 3a. The offer audience catalogue. `engineer` and `contractor` already exist as
--     the PERSONA audiences, and app.org_product_audience maps the business
--     workspaces onto them, so the two organization-kind rows are redundant: carry
--     any offer target to the persona audience, then drop the rows.
update public.offer_audience_types p set feed_ready = p.feed_ready or o.feed_ready
  from public.offer_audience_types o
 where (p.code, o.code) in (('engineer', 'design_office'), ('contractor', 'contractor_company'));

insert into public.product_offer_audiences (offer_id, audience)
select offer_id, 'engineer' from public.product_offer_audiences where audience = 'design_office'
on conflict do nothing;
insert into public.product_offer_audiences (offer_id, audience)
select offer_id, 'contractor' from public.product_offer_audiences where audience = 'contractor_company'
on conflict do nothing;
insert into app.org_type_rename_log
select 'text_values', 'public.product_offer_audiences.audience', count(*)::text
  from public.product_offer_audiences where audience in ('design_office', 'contractor_company') having count(*) > 0
on conflict do nothing;
delete from public.product_offer_audiences where audience in ('design_office', 'contractor_company');
delete from public.offer_audience_types where code in ('design_office', 'contractor_company');

-- 3b. Every other text column that holds an organization type or an audience.
do $$
declare
  col record;
  n   bigint;
begin
  for col in
    select c.oid::regclass::text as rel, a.attname as name
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid and c.relkind in ('r', 'p')
                     and c.relnamespace in ('public'::regnamespace, 'app'::regnamespace)
     where a.attnum > 0 and not a.attisdropped
       and a.atttypid in ('text'::regtype, 'character varying'::regtype)
       and a.attname ~ '(^|_)org(anization)?_type$|^audience(_value)?$'
  loop
    execute format('update %s set %I = case %I when %L then %L else %L end where %I in (%L, %L)',
                   col.rel, col.name, col.name, 'design_office', 'engineer', 'contractor', col.name, 'design_office', 'contractor_company');
    get diagnostics n = row_count;
    if n > 0 then
      insert into app.org_type_rename_log values ('text_values', col.rel || '.' || col.name, n::text) on conflict do nothing;
      raise notice 'rewrote % value(s) in %.%', n, col.rel, col.name;
    end if;
  end loop;
end $$;

-- 4. CHECK constraints over TEXT columns ---------------------------------------
-- A check over an enum column already shows the new label; only one that still
-- names an old literal (text column, or a ::text cast) needs rewriting.
do $$
declare
  ck record;
  v_def text;
begin
  for ck in
    select format('%I.%I', rn.nspname, rc.relname) as rel, c.conname as name, pg_get_constraintdef(c.oid) as def
      from pg_constraint c
      join pg_namespace n on n.oid = c.connamespace and n.nspname in ('public', 'app')
      join pg_class rc on rc.oid = c.conrelid
      join pg_namespace rn on rn.oid = rc.relnamespace
     where c.contype = 'c' and pg_get_constraintdef(c.oid) ~ '''(design_office|contractor_company)'''
  loop
    v_def := replace(replace(ck.def, '''design_office''', '''engineer'''), '''contractor_company''', '''contractor''');
    insert into app.org_type_rename_log values ('constraint', ck.rel || '.' || ck.name, ck.def) on conflict do nothing;
    execute format('alter table %s drop constraint %I', ck.rel, ck.name);
    execute format('alter table %s add constraint %I %s', ck.rel, ck.name, v_def);
  end loop;
end $$;

-- 5. Guard: nothing may still name an old label ------------------------------------
do $$
declare
  v_left text;
begin
  select string_agg(what, E'\n') into v_left from (
    select 'function ' || p.oid::regprocedure::text as what
      from pg_proc p
     where p.pronamespace in ('public'::regnamespace, 'app'::regnamespace) and p.prokind = 'f'
       and p.prosrc ~ '''(design_office|contractor_company)'''
    union all
    select 'constraint ' || c.conrelid::regclass::text || '.' || c.conname
      from pg_constraint c join pg_namespace n on n.oid = c.connamespace and n.nspname in ('public', 'app')
     where pg_get_constraintdef(c.oid) ~ '''(design_office|contractor_company)'''
    union all
    select 'policy ' || schemaname || '.' || tablename || '.' || policyname
      from pg_policies
     where schemaname in ('public', 'app', 'storage')
       and coalesce(qual, '') || ' ' || coalesce(with_check, '') ~ '''(design_office|contractor_company)'''
    union all
    select 'view ' || schemaname || '.' || viewname
      from pg_views
     where schemaname in ('public', 'app') and definition ~ '''(design_office|contractor_company)'''
    union all
    select 'index ' || schemaname || '.' || indexname
      from pg_indexes
     where schemaname in ('public', 'app') and indexdef ~ '''(design_office|contractor_company)'''
    union all
    select 'trigger ' || t.tgrelid::regclass::text || '.' || t.tgname
      from pg_trigger t
     where not t.tgisinternal and pg_get_triggerdef(t.oid) ~ '''(design_office|contractor_company)'''
  ) s;
  if v_left is not null then
    raise exception E'old organization type labels are still reachable:\n%', v_left;
  end if;
  if exists (select 1 from pg_enum e where e.enumtypid = 'public.organization_type'::regtype and e.enumlabel in ('design_office', 'contractor_company')) then
    raise exception 'organization_type still carries an old label';
  end if;
end $$;
