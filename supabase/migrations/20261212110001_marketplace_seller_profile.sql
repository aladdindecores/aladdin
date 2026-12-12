-- Marketplace: the seller storefront shows when the showroom joined and how its buyers rated it.
--
-- marketplace_public_seller (same signature, same grants) gains three fields:
--   since        the day the showroom was approved to sell (marketplace_seller_accounts.approved_at), null if unknown
--   rating_avg   average of the PUBLISHED product ratings across the showroom's products (one decimal), null with none
--   rating_count how many published ratings there are
--   rating_hist  [five-star count, four, three, two, one], for the bars on the storefront
-- Only published reviews of products that are public right now are counted (hidden reviews, drafts, unlisted products change
-- nothing), all three figures from one set.
-- The answer for an unknown, closed or non-public seller is still null.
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
