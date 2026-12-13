-- Showroom cover image.
--
-- A showroom has one business logo (20261015090043) and now one cover picture, the wide band on its seller page. Same ownership
-- model as the logo, and the SAME private bucket, table and storage policies: a pending metadata row, a server-made key, an
-- upload by a manager (org.manage, checked live), a confirm that makes it current, a remove. Nothing about storage access changes.
--   * organization_images.kind        'logo' (the default, every existing row) or 'cover'
--   * organizations.cover_media_id    the pointer to the current cover row, written only by the RPCs below (like logo_media_id)
--   * a trigger refuses a pointer aimed at a row of the other kind, so a cover can never become the logo or the other way round
--   * organization_media_resolve      a member may read the current cover as well as the current logo (the only change to it)
--   * marketplace_public_seller_cover_ref   the public seller page's reference to the cover, service role only, same conditions as
--                                     the logo's: Marketplace open, enabled public seller, current READY image.
alter table public.organization_images
  add column kind text not null default 'logo' check (kind in ('logo', 'cover'));

alter table public.organizations add column cover_media_id uuid;
alter table public.organizations
  add constraint fk_organizations_cover_media_id foreign key (cover_media_id) references public.organization_images (id) on delete set null;
revoke update (cover_media_id) on public.organizations from authenticated;
comment on column public.organizations.cover_media_id is
  'Current cover picture (organization_images.id, kind cover). Set only by organization_cover_confirm_upload, cleared only by organization_cover_remove. Members-only object; the public seller page reads it through marketplace_public_seller_cover_ref.';

create or replace function app.organizations_media_kind_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.logo_media_id is not null and new.logo_media_id is distinct from old.logo_media_id
     and not exists (select 1 from public.organization_images i where i.id = new.logo_media_id and i.kind = 'logo' and i.organization_id = new.id) then
    raise exception 'the logo must be a logo image of this organization' using errcode = '22023';
  end if;
  if new.cover_media_id is not null and new.cover_media_id is distinct from old.cover_media_id
     and not exists (select 1 from public.organization_images i where i.id = new.cover_media_id and i.kind = 'cover' and i.organization_id = new.id) then
    raise exception 'the cover must be a cover image of this organization' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.organizations_media_kind_guard() from public, anon, authenticated, service_role;
create trigger organizations_media_kind_guard
  before update of logo_media_id, cover_media_id on public.organizations
  for each row execute function app.organizations_media_kind_guard();

-- RPCs ------------------------------------------------------------------------------------------------------
create or replace function public.organization_cover_request_upload(p_org_id uuid, p_content_type text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_ext text;
  v_key text;
begin
  if v_uid is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if not app.has_capability(p_org_id, 'org.manage') then
    raise exception 'org.manage required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.organizations o where o.id = p_org_id and o.deleted_at is null) then
    raise exception 'organization not found' using errcode = 'P0002';
  end if;
  v_ext := case p_content_type when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' end;
  if v_ext is null then raise exception 'unsupported content type' using errcode = '22023'; end if;
  v_key := p_org_id::text || '/' || extensions.gen_random_uuid()::text || '.' || v_ext;
  insert into public.organization_images (organization_id, object_key, content_type, state, created_by, kind)
  values (p_org_id, v_key, p_content_type, 'pending', v_uid, 'cover');
  return v_key;
end;
$$;

create or replace function public.organization_cover_confirm_upload(p_object_key text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := (select auth.uid());
  v_row  public.organization_images;
  v_org  uuid;
  v_prev uuid;
  v_prev_key text;
begin
  if v_uid is null then raise exception 'authentication required' using errcode = '42501'; end if;
  select organization_id into v_org from public.organization_images where object_key = p_object_key and kind = 'cover';
  if v_org is null then raise exception 'no matching pending cover upload' using errcode = 'P0002'; end if;
  if not app.has_capability(v_org, 'org.manage') then
    raise exception 'org.manage required' using errcode = '42501';
  end if;
  -- the organization row is locked before its pointer is read, so two confirms cannot both replace the same old cover
  select cover_media_id into v_prev from public.organizations where id = v_org for update;
  select * into v_row from public.organization_images where object_key = p_object_key for update;
  if v_row.state = 'ready' and v_prev = v_row.id then return null; end if; -- the same confirm arriving twice
  if v_row.state <> 'pending' then raise exception 'no matching pending cover upload' using errcode = 'P0002'; end if;
  if v_prev is not null then select object_key into v_prev_key from public.organization_images where id = v_prev; end if;
  update public.organization_images set state = 'ready' where id = v_row.id;
  update public.organizations set cover_media_id = v_row.id where id = v_row.organization_id;
  if v_prev is not null then update public.organization_images set state = 'deleted' where id = v_prev; end if;
  perform app.record_audit_event('organization.image_set', 'organization', v_row.organization_id, v_row.organization_id,
    jsonb_build_object('image_id', v_row.id, 'kind', 'cover'));
  return v_prev_key;
end;
$$;

create or replace function public.organization_cover_remove(p_org_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_prev uuid;
  v_prev_key text;
begin
  if not app.has_capability(p_org_id, 'org.manage') then
    raise exception 'org.manage required' using errcode = '42501';
  end if;
  select cover_media_id into v_prev from public.organizations where id = p_org_id for update;
  if v_prev is null then return null; end if;
  select object_key into v_prev_key from public.organization_images where id = v_prev;
  update public.organizations set cover_media_id = null where id = p_org_id;
  update public.organization_images set state = 'deleted' where id = v_prev;
  perform app.record_audit_event('organization.image_removed', 'organization', p_org_id, p_org_id,
    jsonb_build_object('image_id', v_prev, 'kind', 'cover'));
  return v_prev_key;
end;
$$;

-- The current cover key, for MEMBERS only (the application signs it with the caller's own client).
create or replace function public.organization_cover_current(p_org_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select i.object_key
    from public.organizations o
    join public.organization_images i on i.id = o.cover_media_id and i.organization_id = o.id and i.state = 'ready' and i.kind = 'cover'
   where o.id = p_org_id and o.deleted_at is null and app.is_org_member(o.id);
$$;

revoke execute on function public.organization_cover_request_upload(uuid, text), public.organization_cover_confirm_upload(text),
  public.organization_cover_remove(uuid), public.organization_cover_current(uuid) from public, anon;
grant execute on function public.organization_cover_request_upload(uuid, text), public.organization_cover_confirm_upload(text),
  public.organization_cover_remove(uuid), public.organization_cover_current(uuid) to authenticated;

-- A member may read the current cover as well as the current logo (the single change to the resolver) ---------------------------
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
        join public.organizations o on (o.logo_media_id=i.id or o.cover_media_id=i.id) where i.object_key=p_key and app.is_org_member(o.id));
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

-- Public reference to the cover (service role only; the application proxies the bytes) ----------------------------------------------
create or replace function public.marketplace_public_seller_cover_ref(p_slug text)
returns table (object_key text, content_type text, provider text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_slug is null or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(p_slug) > 120 or not app.marketplace_is_open() then
    return;
  end if;
  return query
    select i.object_key, i.content_type, coalesce(l.provider, 'supabase')::text
      from public.organizations o
      join public.organization_images i on i.id = o.cover_media_id and i.organization_id = o.id and i.state = 'ready' and i.kind = 'cover'
      left join public.media_storage_locations l on l.namespace = 'organization' and l.object_key = i.object_key
     where o.slug = p_slug and o.deleted_at is null and app.marketplace_seller_is_public(o.id);
end;
$$;
comment on function public.marketplace_public_seller_cover_ref(text) is
  'Storage reference of a public seller''s current cover picture, or no row. Service role only (the application proxies the bytes); every public-seller condition is re-checked on each call.';
revoke all on function public.marketplace_public_seller_cover_ref(text) from public, anon, authenticated, service_role;
grant execute on function public.marketplace_public_seller_cover_ref(text) to service_role;
