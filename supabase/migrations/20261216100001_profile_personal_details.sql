-- ===========================================================================
-- Personal details of a personal (end-user) account: first / last name,
-- nationality, and a birthday that can be added once.
--
-- profiles is a private base table (own-row select only; authenticated has no
-- blanket UPDATE grant), so the new columns are self-only and not exposed by
-- the public directory view. Every write goes through one single-purpose RPC.
-- The birthday stays where sign-up already puts it (public.users.birth_date),
-- so there is one source of truth; it is read and first-set through RPCs only.
-- display_name remains the one name shown across the product: setting the name
-- parts also rewrites it (first + last).
-- ===========================================================================

alter table public.profiles
  add column first_name text,
  add column last_name text,
  add column nationality_iso2 text;

alter table public.profiles
  add constraint ck_profiles_first_name_len check (first_name is null or char_length(first_name) between 1 and 40),
  add constraint ck_profiles_last_name_len check (last_name is null or char_length(last_name) between 1 and 40),
  add constraint ck_profiles_nationality_iso2 check (nationality_iso2 is null or nationality_iso2 ~ '^[A-Z]{2}$');

comment on column public.profiles.first_name is 'Self-reported first name. Private. Written only by public.profile_set_name_parts.';
comment on column public.profiles.last_name is 'Self-reported last name. Private. Written only by public.profile_set_name_parts.';
comment on column public.profiles.nationality_iso2 is 'Self-reported nationality (ISO 3166-1 alpha-2, upper case) or NULL. Private. Written only by public.profile_set_nationality.';

-- first + last name; also sets display_name (first + last) and confirms it.
create or replace function public.profile_set_name_parts(p_first text, p_last text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_first text := btrim(coalesce(p_first, ''));
  v_last  text := nullif(btrim(coalesce(p_last, '')), '');
  v_full  text;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if char_length(v_first) < 1 or char_length(v_first) > 40 or char_length(coalesce(v_last, '')) > 40 then
    raise exception 'first name must be 1..40 characters, last name at most 40' using errcode = '22023';
  end if;
  v_full := btrim(v_first || ' ' || coalesce(v_last, ''));

  update public.profiles
    set first_name = v_first,
        last_name = v_last,
        display_name = v_full,
        display_name_confirmed_at = now()
    where user_id = v_uid;

  if not found then
    raise exception 'profile not found for the current user' using errcode = 'P0002';
  end if;
end;
$$;
comment on function public.profile_set_name_parts(text, text) is
  'Sets first_name/last_name and keeps display_name (= first + last) and its confirmation in step.';
revoke execute on function public.profile_set_name_parts(text, text) from public;
grant execute on function public.profile_set_name_parts(text, text) to authenticated;

create or replace function public.profile_set_nationality(p_iso2 text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_iso text := nullif(upper(btrim(coalesce(p_iso2, ''))), '');
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if v_iso is not null and v_iso !~ '^[A-Z]{2}$' then
    raise exception 'nationality must be an ISO 3166-1 alpha-2 code' using errcode = '22023';
  end if;

  update public.profiles set nationality_iso2 = v_iso where user_id = v_uid;

  if not found then
    raise exception 'profile not found for the current user' using errcode = 'P0002';
  end if;
end;
$$;
comment on function public.profile_set_nationality(text) is 'The only write path for profiles.nationality_iso2. NULL or empty clears it.';
revoke execute on function public.profile_set_nationality(text) from public;
grant execute on function public.profile_set_nationality(text) to authenticated;

-- The caller's own birthday (null when none yet).
create or replace function public.my_birth_date()
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select u.birth_date from public.users u where u.id = (select auth.uid());
$$;
comment on function public.my_birth_date() is 'The caller''s own birthday, or NULL. Self only.';
revoke execute on function public.my_birth_date() from public;
grant execute on function public.my_birth_date() to authenticated;

-- A birthday can be added once and never changed ("This cannot be changed later").
create or replace function public.profile_set_birth_date_once(p_birth_date date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_current date;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if p_birth_date is null or p_birth_date < date '1900-01-01' or p_birth_date > current_date then
    raise exception 'birthday must be a real date, not in the future' using errcode = '22023';
  end if;
  select birth_date into v_current from public.users where id = v_uid for update;
  if not found then
    raise exception 'user not found' using errcode = 'P0002';
  end if;
  if v_current is not null then
    raise exception 'birthday is already set and cannot be changed' using errcode = '42501';
  end if;
  update public.users set birth_date = p_birth_date where id = v_uid;
end;
$$;
comment on function public.profile_set_birth_date_once(date) is 'Sets public.users.birth_date only while it is still NULL.';
revoke execute on function public.profile_set_birth_date_once(date) from public;
grant execute on function public.profile_set_birth_date_once(date) to authenticated;
