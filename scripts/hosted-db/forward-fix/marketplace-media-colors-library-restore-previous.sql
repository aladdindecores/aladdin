-- Forward-fix "marketplace-media-colors-library": the same as marketplace-media-colors-restore-previous.sql, for a database that took all four migrations in one
-- push (plan prod-marketplace-seller): 20261214100001, 20261214110001, 20261215090001 and 20261215100001. Only the "later migration" guard differs.
-- NOT a down migration and NOT applied anywhere. Use only with the owner's explicit approval, as a NEW migration (never the SQL Editor). Drops four functions, two
-- CHECK constraints and two columns. The audit action (20261215090001) and the colour option rows (20261215100001) STAY: they are additive and harmless.
-- SAFETY: RAISES (nothing is changed) after a later migration, once any product has a colour saved, or once any video has been placed in an order.
-- The guard and the drops are rehearsed by scripts/hosted-db/marketplace-seller-scratch-proof.mjs.
begin;

do $guard$
declare
  n bigint;
begin
  select count(*) into n from supabase_migrations.schema_migrations where version > '20261215100001';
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
