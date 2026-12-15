-- Marketplace product video: where it sits among the product's images (owner decision 2026-12-14).
--
-- WHAT: the seller arranges the images AND the video together (drag and drop). The images already have sort_order; the
-- video link (marketplace_product_videos, one row per product) gets `position`: its 0-based place in the combined list.
-- NULL means "after the last image" (every existing row, and any video not yet placed). The position is a display
-- preference only: it grants nothing and changes no review or delivery rule.
--
-- Expand-only: one nullable column, two new functions. Nothing is dropped, no existing signature changes.

alter table public.marketplace_product_videos
  add column position smallint;
alter table public.marketplace_product_videos
  add constraint ck_marketplace_product_videos_position check (position is null or position between 0 and 20);

-- Places the video of a product in the combined order. Same rule as the other video writes: an active org.manage member.
create function public.marketplace_product_video_position_set(p_product_id uuid, p_position integer)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_org uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'mp:auth_required' using errcode = '42501';
  end if;
  select seller_organization_id into v_org from public.marketplace_products where id = p_product_id for update;
  if v_org is null or not app.marketplace_video_manager(v_org) then
    raise exception 'mp:not_permitted' using errcode = '42501';
  end if;
  update public.marketplace_product_videos
     set position = case when p_position is null then null else least(greatest(p_position, 0), 20)::smallint end
   where product_id = p_product_id;
end;
$$;

-- Reads it for the seller's managers (null: after the last image, or no video).
create function public.marketplace_product_video_position(p_product_id uuid)
returns smallint language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid; v_pos smallint;
begin
  if (select auth.uid()) is null then
    raise exception 'mp:auth_required' using errcode = '42501';
  end if;
  select seller_organization_id into v_org from public.marketplace_products where id = p_product_id;
  if v_org is null or not app.marketplace_video_manager(v_org) then
    raise exception 'mp:not_permitted' using errcode = '42501';
  end if;
  select position into v_pos from public.marketplace_product_videos where product_id = p_product_id;
  return v_pos;
end;
$$;

revoke all on function public.marketplace_product_video_position_set(uuid, integer) from public, anon, authenticated, service_role;
revoke all on function public.marketplace_product_video_position(uuid) from public, anon, authenticated, service_role;
grant execute on function public.marketplace_product_video_position_set(uuid, integer) to authenticated;
grant execute on function public.marketplace_product_video_position(uuid) to authenticated;
