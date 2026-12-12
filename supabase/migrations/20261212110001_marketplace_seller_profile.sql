-- Marketplace: the seller storefront shows when the showroom joined and how its buyers rated it.
--
-- marketplace_public_seller (same signature, same grants) gains three fields:
--   since        the day the showroom was approved to sell (marketplace_seller_accounts.approved_at), null if unknown
--   rating_avg   average of the PUBLISHED product ratings across the showroom's products (one decimal), null with none
--   rating_count how many published ratings there are
--   rating_hist  [five-star count, four, three, two, one], for the bars on the storefront
-- Only published reviews of products the showroom sells are counted, so a hidden review changes nothing here.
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
begin
  if p_slug is null or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(p_slug) > 120 or not app.marketplace_is_open() then
    return null;
  end if;
  select * into o from public.organizations where slug = p_slug and deleted_at is null;
  if not found or not app.marketplace_seller_is_public(o.id) then
    return null;
  end if;
  return jsonb_build_object(
    'slug', o.slug, 'name', o.name, 'official', o.business_verified_at is not null,
    'product_count', (select count(*) from public.marketplace_products p
                      where p.seller_organization_id = o.id and p.status = 'published' and app.marketplace_product_is_listed(p.id)),
    'since', (select a.approved_at from public.marketplace_seller_accounts a where a.organization_id = o.id),
    'rating_avg', (select round(avg(r.rating)::numeric, 1) from public.marketplace_product_reviews r
                   join public.marketplace_products p on p.id = r.product_id
                   where p.seller_organization_id = o.id and r.status = 'published'),
    'rating_count', (select count(*) from public.marketplace_product_reviews r
                     join public.marketplace_products p on p.id = r.product_id
                     where p.seller_organization_id = o.id and r.status = 'published'),
    'rating_hist', (select jsonb_build_array(
                      count(*) filter (where r.rating = 5), count(*) filter (where r.rating = 4), count(*) filter (where r.rating = 3),
                      count(*) filter (where r.rating = 2), count(*) filter (where r.rating = 1))
                    from public.marketplace_product_reviews r
                    join public.marketplace_products p on p.id = r.product_id
                    where p.seller_organization_id = o.id and r.status = 'published'));
end;
$$;
