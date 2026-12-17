-- The birthday can be changed after it is saved.
--
-- 20261216100001 made it a one-time field (`profile_set_birth_date_once` refuses once `users.birth_date` is set). The product decision
-- is the opposite: a person can correct their birthday later. Sign-up still requires 18+ (that rule lives in the sign-up flow); changing
-- it afterwards has no age rule, only "a real date, not in the future" (the same bounds as before).
--
-- A NEW function instead of editing the old one: the old one is live in Production and the frontend that calls it keeps working while
-- this ships (database first, then the frontend that calls the new name). It stays, unused afterwards, until a later cleanup.
create or replace function public.profile_set_birth_date(p_birth_date date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if p_birth_date is null or p_birth_date < date '1900-01-01' or p_birth_date > current_date then
    raise exception 'birthday must be a real date, not in the future' using errcode = '22023';
  end if;
  update public.users set birth_date = p_birth_date where id = v_uid;
  if not found then
    raise exception 'user not found' using errcode = 'P0002';
  end if;
end;
$$;
comment on function public.profile_set_birth_date(date) is 'Sets or changes the caller''s own public.users.birth_date (a real date, not in the future).';
revoke execute on function public.profile_set_birth_date(date) from public;
grant execute on function public.profile_set_birth_date(date) to authenticated;

comment on function public.profile_set_birth_date_once(date) is 'Superseded by profile_set_birth_date (the birthday is editable). Sets birth_date only while it is still NULL.';
