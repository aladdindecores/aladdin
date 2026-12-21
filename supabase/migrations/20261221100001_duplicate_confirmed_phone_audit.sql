-- A number confirmed by a second account is allowed, and Admin is told (owner decision 2026-12-21, "middle" option).
--
-- WHY: a confirmed number proves possession, not exclusivity. Recipient and WhatsApp numbers are contact data, not identity
-- (the sign-in number stays unique per account), and one person may legitimately hold several accounts or share a delivery
-- phone. Refusing a repeat would also tell anyone which numbers already have an account here. So nothing is refused; instead,
-- when an account confirms a number that another account already holds, an audit row is written for Admin to see.
--
-- WHAT "another account" means: a different person or organization holding the same number as an organization-confirmed number,
-- a person-confirmed extra number, or a verified sign-in number. The same person re-using their own number across their own
-- organizations or as their own extra number is NOT a duplicate (one login = one account).
--
-- Expand-only: registers one audit action and adds two AFTER INSERT triggers on tables written only by the verify functions.
-- No grants, no existing function and no existing row change. The audit row keeps only the last four digits.

select app.audit_actions_add(array['phone.duplicate_confirmed']);

create function app.tg_confirmed_phone_duplicate()
returns trigger language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor  uuid;
  v_org    uuid;
  v_scope  text;
  v_others integer;
begin
  if tg_table_name = 'organization_confirmed_phones' then
    v_scope := 'organization'; v_org := new.organization_id; v_actor := new.confirmed_by;
  else
    v_scope := 'person'; v_actor := new.user_id;
  end if;

  select (select count(*) from app.organization_confirmed_phones x
           where x.phone_e164 = new.phone_e164
             and x.organization_id is distinct from v_org
             and x.confirmed_by is distinct from v_actor)
       + (select count(*) from app.user_confirmed_phones x
           where x.phone_e164 = new.phone_e164 and x.user_id is distinct from v_actor)
       + (select count(*) from public.profiles p
           where p.phone_e164 = new.phone_e164 and p.phone_verified_at is not null and p.deleted_at is null
             and p.user_id is distinct from v_actor)
    into v_others;

  if v_others > 0 then
    insert into public.audit_log (actor_user_id, action, subject_type, subject_id, organization_id, metadata)
    values (v_actor, 'phone.duplicate_confirmed', case when v_org is null then 'user' else 'organization' end,
            coalesce(v_org, v_actor), v_org,
            jsonb_build_object('scope', v_scope, 'other_holders', v_others, 'phone_last4', right(new.phone_e164, 4)));
  end if;
  return null;
end;
$$;
revoke all on function app.tg_confirmed_phone_duplicate() from public, anon, authenticated, service_role;

create trigger tg_organization_confirmed_phone_duplicate
  after insert on app.organization_confirmed_phones
  for each row execute function app.tg_confirmed_phone_duplicate();
create trigger tg_user_confirmed_phone_duplicate
  after insert on app.user_confirmed_phones
  for each row execute function app.tg_confirmed_phone_duplicate();
