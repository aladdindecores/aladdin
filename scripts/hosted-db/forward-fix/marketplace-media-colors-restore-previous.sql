-- Forward-fix "marketplace-media-colors": restore what 20261214100001_marketplace_product_video_position.sql and 20261214110001_marketplace_product_colors.sql added.
-- NOT a down migration and NOT applied anywhere. Use only with the owner's explicit approval, on a hosted database, through the Supabase migration path
-- as a NEW migration (never the SQL Editor). Drops four functions, two CHECK constraints and two columns.
-- SAFETY: RAISES (nothing is changed) after a later migration, once any product has a colour saved, or once any video has been placed in an order.
-- Proved by scripts/hosted-db/marketplace-media-colors-scratch-proof.mjs when that proof is added; until then verified by review only.
begin;

do $guard$
declare
  n bigint;
begin
  select count(*) into n from supabase_migrations.schema_migrations where version > '20261214110001';
  if n <> 0 then raise exception 'marketplace-media-colors forward-fix refused: % later migration(s) are applied', n; end if;
  select count(*) into n from public.marketplace_products where color_items <> '[]'::jsonb;
  if n <> 0 then raise exception 'marketplace-media-colors forward-fix refused: % product(s) have colours saved', n; end if;
  select count(*) into n from public.marketplace_product_videos where position is not null;
  if n <> 0 then raise exception 'marketplace-media-colors forward-fix refused: % video(s) have a position', n; end if;
end
$guard$;

drop function public.marketplace_seller_product_colors_get(uuid);
drop function public.marketplace_seller_product_colors_set(uuid, jsonb);
drop function public.marketplace_product_video_position(uuid);
drop function public.marketplace_product_video_position_set(uuid, integer);

alter table public.marketplace_products drop constraint ck_marketplace_products_color_items;
alter table public.marketplace_products drop column color_items;
alter table public.marketplace_product_videos drop constraint ck_marketplace_product_videos_position;
alter table public.marketplace_product_videos drop column position;

commit;
