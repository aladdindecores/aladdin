-- Unified product colours (owner decision 2026-12-14).
--
-- WHAT: the product form had its colour editor (a searchable library, a custom hex value, an optional name, up to 12
-- colours) on the legacy product table (products.color_items). The unified form writes marketplace_products, which only
-- had colour as a variant option, so that editor was lost. This gives marketplace_products the same ordered list:
--   marketplace_products.color_items  jsonb  [{ name, hex, code? }, ...]   (up to 12, same shape as products.color_items)
-- written by marketplace_seller_product_colors_set and read by marketplace_seller_product_colors_get (the same
-- membership rule as the other product writes). The list is normalized by the one shared function
-- app.normalize_product_color_items, so a colour is validated exactly as on the legacy table.
--
-- Expand-only: one column with a default, two new functions. Nothing is dropped; the save RPC is untouched.

-- The colour save records `product.colors_set`; the audit log only accepts registered actions (ck_audit_action_known).
select app.audit_actions_add(array['product.colors_set']);

alter table public.marketplace_products
  add column color_items jsonb not null default '[]'::jsonb;
alter table public.marketplace_products
  add constraint ck_marketplace_products_color_items
  check (jsonb_typeof(color_items) = 'array' and jsonb_array_length(color_items) <= 12);

create function public.marketplace_seller_product_colors_set(p_product_id uuid, p_colors jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_org    uuid;
  v_status text;
  v_items  jsonb;
begin
  select seller_organization_id, status into v_org, v_status
    from public.marketplace_products where id = p_product_id for update;
  if v_org is null then
    raise exception 'mp:not_found' using errcode = '42501';
  end if;
  perform app.marketplace_assert_catalog_writer(v_org);
  if v_status = 'archived' then
    raise exception 'mp:archived' using errcode = '23514';
  end if;
  begin
    v_items := app.normalize_product_color_items(p_colors);
  exception when sqlstate '22023' then
    raise exception 'mp:colors_invalid' using errcode = '22023';
  end;
  update public.marketplace_products set color_items = v_items where id = p_product_id;
  perform app.record_audit_event('product.colors_set', 'marketplace_product', p_product_id, v_org,
    jsonb_build_object('count', jsonb_array_length(v_items)));
  return v_items;
end;
$$;

create function public.marketplace_seller_product_colors_get(p_product_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org   uuid;
  v_items jsonb;
begin
  select seller_organization_id, color_items into v_org, v_items
    from public.marketplace_products where id = p_product_id;
  if v_org is null or (select auth.uid()) is null or not app.is_org_member(v_org) then
    raise exception 'mp:not_found' using errcode = '42501';
  end if;
  return v_items;
end;
$$;

revoke all on function public.marketplace_seller_product_colors_set(uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.marketplace_seller_product_colors_get(uuid) from public, anon, authenticated, service_role;
grant execute on function public.marketplace_seller_product_colors_set(uuid, jsonb) to authenticated;
grant execute on function public.marketplace_seller_product_colors_get(uuid) to authenticated;
