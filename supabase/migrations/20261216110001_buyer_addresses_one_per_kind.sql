-- ===========================================================================
-- Buyer addresses: one per kind (Home, Work, Other), so at most three.
--
-- The earlier cap was 10 per user (marketplace_buyer_address_save, 54000). The
-- product now allows exactly one address of each kind. This is enforced in the
-- database by a trigger rather than a unique index: an index would fail to
-- build on any account that already holds two addresses of one kind, and the
-- existing rows must not be touched. The trigger only judges rows being written
-- from now on, so such an account keeps what it has, cannot add another of the
-- same kind, and may still edit or delete them.
-- ===========================================================================

create or replace function app.mp_buyer_addr_one_per_kind()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.kind is not distinct from old.kind and new.user_id is not distinct from old.user_id then
    return new;  -- an edit that does not change the kind
  end if;
  if exists (
    select 1 from public.marketplace_buyer_addresses a
     where a.user_id = new.user_id and a.kind = new.kind and a.id <> new.id
  ) then
    raise exception 'an address of this kind already exists' using errcode = '54000';
  end if;
  if tg_op = 'INSERT' and (select count(*) from public.marketplace_buyer_addresses a where a.user_id = new.user_id) >= 3 then
    raise exception 'at most three addresses (home, work, other)' using errcode = '54000';
  end if;
  return new;
end;
$$;
comment on function app.mp_buyer_addr_one_per_kind() is
  'One buyer address per kind (home, work, other), at most three. Judges new writes only; existing rows are left alone.';

revoke all on function app.mp_buyer_addr_one_per_kind() from public, anon, authenticated, service_role;

drop trigger if exists trg_mp_buyer_addr_one_per_kind on public.marketplace_buyer_addresses;
create trigger trg_mp_buyer_addr_one_per_kind
  before insert or update of kind, user_id on public.marketplace_buyer_addresses
  for each row execute function app.mp_buyer_addr_one_per_kind();
