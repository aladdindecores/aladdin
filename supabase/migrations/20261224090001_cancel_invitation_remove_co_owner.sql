-- Two one-account follow-ups.
--
-- A. A manager can cancel a pending invitation. The row stays (status 'revoked'), so invitation_accept already refuses
--    its link; there was simply no way to set that status.
-- B. The verified co-owner feature is retired: one login, one business, so co-ownership no longer unlocks anything.
--    Its three entry points are dropped. public.org_co_owners, the internal helpers and the enum value stay: they are
--    history, and no new record can be created without the request function.

create function public.invitation_revoke(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.organization_invitations;
begin
  select * into v_inv from public.organization_invitations where id = p_invitation_id for update;
  -- An unknown id and another business's id answer the same way: no enumeration.
  if v_inv.id is null or not app.has_capability(v_inv.organization_id, 'org.members.manage') then
    raise exception 'org.members.manage required' using errcode = '42501';
  end if;
  if v_inv.status <> 'pending' then
    raise exception 'only a pending invitation can be cancelled' using errcode = '22023';
  end if;
  update public.organization_invitations set status = 'revoked' where id = v_inv.id;
end;
$$;
comment on function public.invitation_revoke(uuid) is 'Cancel a pending org invitation so its link stops working. Requires org.members.manage in the inviting organization.';

revoke execute on function public.invitation_revoke(uuid) from public, anon, service_role;
grant execute on function public.invitation_revoke(uuid) to authenticated;

-- migration-policy: destructive-reviewed - checked 2026-12-23, owner approved: released apps (4654c257, 140590c9) hide the co-owner section when my_co_owner_state fails, the request button exists only inside it, and nothing calls org_co_owner_revoke.
drop function public.org_co_owner_request(uuid, text);
drop function public.org_co_owner_revoke(uuid, uuid, text);
drop function public.my_co_owner_state();
