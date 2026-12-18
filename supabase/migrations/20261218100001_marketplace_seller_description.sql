-- ===========================================================================
-- The public seller page shows the business description.
--
-- public.marketplace_public_seller(p_slug) returned the name, the rating figures, the
-- product count and the day the seller joined, but not the description the owner writes in
-- Settings (organizations.description, <= 250 characters). Only the returned object grows by
-- one key, 'description' (null when empty); the signature, the visibility rules, the
-- security-definer / search_path setup and the grants are those of
-- 20261213110001_marketplace_seller_profile.sql. No table, row or grant changes.
-- ===========================================================================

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
    'rating_hist', v_hist,
    -- the business description the owner wrote in Settings; absent (null) when there is none
    'description', nullif(btrim(o.description), ''));
end;
$$;
