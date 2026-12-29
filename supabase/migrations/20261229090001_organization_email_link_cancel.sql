-- A business e-mail link whose message could not be sent is cancelled, so it does not count against the limits of
-- public.organization_email_link_start (one a minute, three an hour). Adds one function; changes no table and no other function.

create function public.organization_email_link_cancel(p_user_id uuid, p_token_hash bytea)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from app.organization_email_links l where l.token_hash = p_token_hash and l.requested_by = p_user_id and l.used_at is null;
  return found;
end;
$$;
comment on function public.organization_email_link_cancel(uuid, bytea) is
  'service_role only. The server could not send the message of this link: forget it. A used link, or one another person asked for, stays.';

revoke all on function public.organization_email_link_cancel(uuid, bytea) from public, anon, authenticated, service_role;
grant execute on function public.organization_email_link_cancel(uuid, bytea) to service_role;
