-- Forward-fix "pdf-ceiling": restore what 20261213090001_pdf_ceiling_60mib.sql changed (the 25 MiB ceiling of product PDFs).
-- NOT a down migration and NOT applied anywhere. Use only with the owner's explicit approval, on a hosted database, through the Supabase migration path
-- as a NEW migration (never the SQL Editor). Function and CHECK constraint only: same signatures, so grants are unchanged.
-- SAFETY: RAISES (nothing is changed) after a later migration (the two personal migrations 20261213100001/2 touch other objects and do not count) or while a stored PDF limit is above 25 MiB (an administrator lowers it first). Idempotent.
-- Proved by scripts/hosted-db/pdf-ceiling-scratch-proof.mjs.
begin;

do $guard$
declare
  n bigint;
begin
  select count(*) into n from supabase_migrations.schema_migrations where version > '20261213090001' and version not in ('20261213100001', '20261213100002');
  if n <> 0 then raise exception 'pdf-ceiling forward-fix refused: % later migration(s) are applied', n; end if;
  select count(*) into n from public.media_limits where kind = 'pdf' and (max_bytes > 26214400 or default_bytes > 26214400);
  if n <> 0 then raise exception 'pdf-ceiling forward-fix refused: a stored PDF limit is above 25 MiB'; end if;
end
$guard$;

alter table public.media_limits drop constraint media_limits_ceiling_ck;
alter table public.media_limits add constraint media_limits_ceiling_ck check (
  (kind = 'image' and max_bytes between 102400 and 20971520 and default_bytes between 102400 and 20971520)
  or (kind = 'video' and max_bytes between 1048576 and 1073741824 and default_bytes between 1048576 and 1073741824)
  or (kind = 'pdf' and max_bytes between 102400 and 26214400 and default_bytes between 102400 and 26214400));

create or replace function public.admin_media_limit_set(p_kind text, p_place text, p_max_bytes bigint, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor   uuid := (select auth.uid());
  v_old     bigint;
  v_ceiling bigint;
  v_floor   bigint;
begin
  if v_actor is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if not app.has_admin_permission('media_limits.manage') then
    raise exception 'permission media_limits.manage is required' using errcode = '42501';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 3 and 500 then
    raise exception 'a reason of 3-500 characters is required' using errcode = '22023';
  end if;
  select max_bytes into v_old from public.media_limits where kind = p_kind and place = p_place for update;
  if not found then
    raise exception 'unknown place' using errcode = '22023';
  end if;
  v_ceiling := case p_kind when 'image' then 20971520 when 'pdf' then 26214400 else 1073741824 end;
  v_floor   := case p_kind when 'image' then 102400 when 'pdf' then 102400 else 1048576 end;
  if p_max_bytes is null or p_max_bytes > v_ceiling then
    raise exception 'the limit exceeds the platform ceiling' using errcode = '22023', detail = v_ceiling::text;
  end if;
  if p_max_bytes < v_floor then
    raise exception 'the limit is below the minimum' using errcode = '22023', detail = v_floor::text;
  end if;
  if p_max_bytes = v_old then
    return jsonb_build_object('kind', p_kind, 'place', p_place, 'max_bytes', v_old, 'changed', false);
  end if;
  update public.media_limits set max_bytes = p_max_bytes, updated_at = now(), updated_by = v_actor
   where kind = p_kind and place = p_place;
  insert into public.media_limit_events (kind, place, old_bytes, new_bytes, actor_id, reason)
  values (p_kind, p_place, v_old, p_max_bytes, v_actor, btrim(p_reason));
  return jsonb_build_object('kind', p_kind, 'place', p_place, 'max_bytes', p_max_bytes, 'changed', true);
end;
$$;

create or replace function public.media_limits_get()
returns table (kind text, place text, max_bytes bigint, default_bytes bigint, ceiling_bytes bigint, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.kind, l.place, l.max_bytes, l.default_bytes,
         case l.kind when 'image' then 20971520::bigint when 'pdf' then 26214400::bigint else 1073741824::bigint end,
         l.updated_at
    from public.media_limits l
   order by l.kind, l.place;
$$;

commit;
