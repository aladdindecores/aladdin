-- A person's own finishing projects ("مشاريعي"). Not public.projects, which is the execution record of a
-- B2B order between two organizations. Owner-only: read through RLS, written only through the two RPCs.
create table public.personal_projects (
  id         uuid primary key default extensions.gen_random_uuid(),
  owner_id   uuid not null references public.users (id) on delete cascade,
  title      text not null check (char_length(title) between 2 and 120),
  space_type text not null check (space_type in ('apartment', 'villa', 'office', 'shop', 'other')),
  location   text check (location is null or char_length(location) <= 120),
  stage      text not null default 'planning' check (stage in ('planning', 'products', 'execution', 'delivery', 'done')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index personal_projects_owner on public.personal_projects (owner_id, updated_at desc);
create trigger personal_projects_updated_at before update on public.personal_projects
  for each row execute function app.set_updated_at();

alter table public.personal_projects enable row level security;
create policy personal_projects_owner_read on public.personal_projects for select to authenticated
  using (owner_id = (select auth.uid()));
revoke all on public.personal_projects from anon, authenticated;
grant select on public.personal_projects to authenticated;

-- p_id null creates; otherwise it edits the caller's own project.
create function public.personal_project_save(
  p_id uuid, p_title text, p_space_type text, p_location text default null, p_stage text default 'planning'
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_verified_caller();
  v_title text := btrim(coalesce(p_title, ''));
  v_location text := nullif(btrim(coalesce(p_location, '')), '');
  v_id uuid;
begin
  if p_id is null then
    -- Per-owner lock so the limit holds under concurrent creates.
    perform 1 from public.users where id = v_uid for update;
    if (select count(*) from public.personal_projects where owner_id = v_uid) >= 50 then
      raise exception 'project limit reached' using errcode = '22023';
    end if;
    insert into public.personal_projects (owner_id, title, space_type, location, stage)
    values (v_uid, v_title, p_space_type, v_location, p_stage)
    returning id into v_id;
  else
    update public.personal_projects
       set title = v_title, space_type = p_space_type, location = v_location, stage = p_stage
     where id = p_id and owner_id = v_uid
    returning id into v_id;
    if v_id is null then
      raise exception 'project not found' using errcode = '42501';
    end if;
  end if;
  return v_id;
end; $$;

create function public.personal_project_delete(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require_verified_caller();
begin
  delete from public.personal_projects where id = p_id and owner_id = v_uid;
  if not found then
    raise exception 'project not found' using errcode = '42501';
  end if;
end; $$;

revoke all on function public.personal_project_save(uuid, text, text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.personal_project_delete(uuid) from public, anon, authenticated, service_role;
grant execute on function public.personal_project_save(uuid, text, text, text, text) to authenticated;
grant execute on function public.personal_project_delete(uuid) to authenticated;
