-- Forward-fix "marketplace-seller": undo 20261213110001 (seller page figures), 20261213120001 (showroom cover) and 20261213130001 (product WhatsApp contact).
-- NOT a down migration and NOT applied anywhere. Use only with the owner's explicit approval, on a hosted database, through the Supabase migration path
-- as a NEW migration (never the SQL Editor). The two replaced functions get their previous definitions back (same signatures, so grants are unchanged).
-- SAFETY: RAISES (nothing is changed) after a later migration or once any cover image row exists (dropping the columns would lose it). Idempotent.
-- Proved by scripts/hosted-db/marketplace-seller-scratch-proof.mjs.
begin;

do $guard$
declare
  n bigint := 0;
begin
  select count(*) into n from supabase_migrations.schema_migrations where version > '20261213130001' and version not in ('20261214100001', '20261214110001');
  -- The marketplace-media-colors forward-fix is itself a new migration. It must run FIRST (its columns are still there until it does),
  -- and it is the only later migration this fix accepts: one extra migration, and only once both media migrations are in the ledger
  -- and the colour column is gone.
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'marketplace_products' and column_name = 'color_items') then
    raise exception 'marketplace-seller forward-fix refused: run the marketplace-media-colors forward-fix first';
  end if;
  if n > 1 or (n = 1 and (select count(*) from supabase_migrations.schema_migrations where version in ('20261214100001', '20261214110001')) <> 2) then
    raise exception 'marketplace-seller forward-fix refused: % later migration(s) are applied', n;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'organization_images' and column_name = 'kind') then
    execute $q$select count(*) from public.organization_images where kind = 'cover'$q$ into n;
    if n <> 0 then raise exception 'marketplace-seller forward-fix refused: % cover image row(s) exist', n; end if;
  end if;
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
                      where p.seller_organization_id = o.id and p.status = 'published' and app.marketplace_product_is_listed(p.id)));
end;
$$;

create or replace function public.organization_media_resolve(p_namespace text,p_key text,p_operation text,p_workspace uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m jsonb; allowed boolean := false; v_provider text; v_uid uuid := (select auth.uid());
begin
  if p_namespace not in ('product','organization','request','verification','marketplace') or v_uid is null
    or not app.account_is_active(v_uid) then return null; end if;
  m:=app.media_metadata(p_namespace,p_key);
  -- A personal purchase request and a buyer's marketplace receipt have no organization (buyer-owned; their limits are per user,
  -- never charged to the showroom); every other namespace needs a live one.
  if m is null or (p_namespace<>'request' and not (p_namespace='marketplace' and m->>'organization' is null) and not exists(select 1 from public.organizations
      where id=(m->>'organization')::uuid and deleted_at is null)) then return null; end if;
  if p_operation='upload' then
    allowed:=m->>'state'='pending' and (m->>'createdAt')::timestamptz>now()-interval '24 hours'
      and case p_namespace when 'product' then app.can_upload_product_image_object(p_key)
          when 'request' then app.can_upload_request_image_object(p_key)
          when 'verification' then app.can_upload_bv_object(p_key)
          when 'marketplace' then app.marketplace_media_can_upload(p_key)
          else app.can_upload_organization_image_object(p_key) end;
  elsif p_operation='read' then
    if p_namespace='product' then
      allowed:=m->>'state'='ready' and (app.is_org_member((m->>'organization')::uuid)
        or exists(select 1 from public.product_images i where i.object_key=p_key
          and app.product_is_public(i.product_id) and app.product_image_viewable(i.product_id,p_workspace)));
    elsif p_namespace='request' then
      -- The requester side, or another workspace that may read the request RIGHT NOW (re-checked per use).
      allowed:=m->>'state'='ready' and exists(select 1 from public.purchase_request_images i
        where i.object_key=p_key and (app.is_request_owner_side(i.request_id)
          or (p_workspace is not null and app.request_image_viewable(i.request_id,p_workspace))));
    elsif p_namespace='verification' then
      allowed:=m->>'state'='ready' and app.can_read_bv_object(p_key);
    elsif p_namespace='marketplace' then
      -- Signed-in reads: the seller's members and media moderators. The public shop uses marketplace_public_image_ref.
      allowed:=m->>'state'='ready' and app.marketplace_media_can_read(p_key);
    else
      allowed:=m->>'state'='ready' and exists(select 1 from public.organization_images i
        join public.organizations o on o.logo_media_id=i.id where i.object_key=p_key and app.is_org_member(o.id));
    end if;
  elsif p_operation='delete' then
    allowed:=m->>'state'='deleted' and case p_namespace
      when 'product' then app.can_write_catalog((m->>'organization')::uuid)
      when 'request' then app.can_delete_request_image_object(p_key)
      when 'verification' then app.can_delete_bv_object(p_key)
      when 'marketplace' then app.marketplace_media_can_delete(p_key)
      else app.has_capability((m->>'organization')::uuid,'org.manage') end;
  end if;
  if not coalesce(allowed,false) then return null; end if;
  select provider into v_provider from public.media_storage_locations where namespace=p_namespace and object_key=p_key;
  return jsonb_build_object('provider',coalesce(v_provider,'supabase'),'reserved',v_provider is not null,
    'contentType',m->>'contentType','state',m->>'state',
    'owner',case when p_operation='upload' or (m->>'owner')::uuid=v_uid then m->>'owner' else null end);
end;
$$;

drop function if exists public.marketplace_public_product_contact(text);
drop function if exists public.marketplace_public_seller_cover_ref(text);
drop function if exists public.organization_cover_request_upload(uuid, text);
drop function if exists public.organization_cover_confirm_upload(text);
drop function if exists public.organization_cover_remove(uuid);
drop function if exists public.organization_cover_current(uuid);
drop trigger if exists organizations_media_kind_guard on public.organizations;
drop function if exists app.organizations_media_kind_guard();
alter table public.organizations drop column if exists cover_media_id;
alter table public.organization_images drop column if exists kind;

commit;
