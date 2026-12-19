-- Forward-fix "seller-description": restore what 20261218100001 changed.
-- NOT a down migration and NOT applied anywhere. Use only with the owner's explicit approval, on a hosted database, through the Supabase migration path
-- as a NEW migration (never the SQL Editor).
--   20261218100001  public.marketplace_public_seller(text) returned one more key, 'description'. This puts the previous body back, verbatim from
--                   20261213110001_marketplace_seller_profile.sql (same signature, security definer, search_path and grants; create or replace keeps them).
-- No data is touched. ORDER: run account-approval-restore-previous.sql FIRST when 20261218110001..130001 are applied; when the birthday, profile-addresses or org-type fixes are needed too, run this one before them.
-- SAFETY: RAISES (nothing is changed) after a later migration. Proved by CI (seller-description-apply-proof).
begin;

do $guard$
declare
  n bigint;
begin
  select count(*) into n from supabase_migrations.schema_migrations where version > '20261218100001' and version not in ('20261218110001', '20261218120001', '20261218130001', '20261218140001');
  if n <> 0 then raise exception 'seller-description forward-fix refused: % later migration(s) are applied', n; end if;
end
$guard$;

create or replace function public.marketplace_public_seller(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  o public.organizations;
  v_avg numeric;
  v_count bigint;
  v_hist jsonb;
begin
  if p_slug is null or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(p_slug) > 120 or not app.marketplace_is_open() then
    return null;
  end if;
  select * into o from public.organizations where slug = p_slug and deleted_at is null;
  if not found or not app.marketplace_seller_is_public(o.id) then
    return null;
  end if;
  -- One set for all three figures: published reviews of the showroom's products that are public right now (the rule the
  -- product page's own reviews use), so the average, the count and the bars cannot disagree with each other.
  select round(avg(r.rating)::numeric, 1), count(*),
         jsonb_build_array(count(*) filter (where r.rating = 5), count(*) filter (where r.rating = 4), count(*) filter (where r.rating = 3),
                           count(*) filter (where r.rating = 2), count(*) filter (where r.rating = 1))
    into v_avg, v_count, v_hist
    from public.marketplace_product_reviews r
    join public.marketplace_products p on p.id = r.product_id
   where p.seller_organization_id = o.id and r.status = 'published' and app.marketplace_product_is_public(p.id);
  return jsonb_build_object(
    'slug', o.slug, 'name', o.name, 'official', o.business_verified_at is not null,
    'product_count', (select count(*) from public.marketplace_products p
                      where p.seller_organization_id = o.id and p.status = 'published' and app.marketplace_product_is_listed(p.id)),
    'since', (select a.approved_at from public.marketplace_seller_accounts a where a.organization_id = o.id),
    'rating_avg', v_avg,
    'rating_count', v_count,
    'rating_hist', v_hist);
end;
$$;

commit;
