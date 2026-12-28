-- An organization confirms its business e-mail through a link (as it confirms its numbers by code: 20261221090001).
--
-- WHAT
--   1. app.organization_confirmed_emails: this organization proved this address. A changed address has no row, so it is unconfirmed.
--   2. app.organization_email_links: one row per link sent. Only the SHA-256 of a token is stored. It also counts the limits.
--   3. Start, peek and confirm for the server (service_role), and one question for the settings page.
--
-- It is not a sign-in e-mail and not the personal contact e-mail (20261024090006): it writes neither, reserves nothing and needs no
-- password, because the only thing it proves is that the address already written on the business can be read by it.
-- Opening a link writes nothing (mail scanners open links): only the confirm call does.

select app.audit_actions_add(array['organization.email_confirm_started', 'organization.email_confirmed']);

create table app.organization_confirmed_emails (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  email           text not null check (email = lower(btrim(email)) and char_length(email) <= 254),
  confirmed_by    uuid references public.users (id) on delete set null,
  confirmed_at    timestamptz not null default now(),
  primary key (organization_id, email)
);
comment on table app.organization_confirmed_emails is
  'Business e-mails an organization proved by link. Written only by public.organization_email_link_confirm; never a sign-in method.';

create table app.organization_email_links (
  token_hash      bytea primary key check (octet_length(token_hash) = 32),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  email           text not null,
  requested_by    uuid not null references public.users (id) on delete cascade,
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null,
  used_at         timestamptz
);
comment on table app.organization_email_links is
  'Links sent to confirm a business e-mail: the hash of the token only. Rows older than a day are removed by the next link to the same organization.';
create index ix_organization_email_links_org on app.organization_email_links (organization_id, created_at desc);
create index ix_organization_email_links_user on app.organization_email_links (requested_by, created_at desc);
create index ix_organization_email_links_email on app.organization_email_links (email, created_at desc);

alter table app.organization_confirmed_emails enable row level security;
alter table app.organization_email_links enable row level security;
revoke all on app.organization_confirmed_emails, app.organization_email_links from public, anon, authenticated, service_role;

-- org.manage of a server-authenticated user (app.has_capability reads auth.uid()).
create function app.user_holds_org_manage(p_user_id uuid, p_org_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from public.memberships m
      join public.membership_capabilities c on c.membership_id = m.id and c.capability_key = 'org.manage'
      join public.users u on u.id = m.user_id and u.status in ('active', 'pending_verification')
      join public.organizations o on o.id = m.organization_id and o.deleted_at is null and o.status <> 'suspended'
     where m.user_id = p_user_id and m.organization_id = p_org_id and m.status = 'active');
$$;

-- Confirmed by link, or the confirmed sign-in or contact e-mail of someone who manages the organization.
create function app.organization_email_is_confirmed(p_org uuid, p_email text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.organization_confirmed_emails x where x.organization_id = p_org and x.email = lower(btrim(p_email)))
      or exists (
    select 1
      from public.memberships m
      join public.membership_capabilities c on c.membership_id = m.id and c.capability_key = 'org.manage'
      join public.users u on u.id = m.user_id and u.status not in ('suspended', 'deactivated')
     where m.organization_id = p_org and m.status = 'active'
       and (exists (select 1 from auth.users a
                     where a.id = m.user_id and a.email_confirmed_at is not null and lower(btrim(a.email)) = lower(btrim(p_email)))
            or exists (select 1 from app.contact_emails e
                        where e.user_id = m.user_id and e.status = 'verified' and e.email = lower(btrim(p_email)))));
$$;

create function public.organization_email_confirmed(p_org_id uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.has_capability(p_org_id, 'org.manage') then
    raise exception 'permission required' using errcode = '42501';
  end if;
  return app.organization_email_is_confirmed(p_org_id, (select o.contact_email from public.organizations o where o.id = p_org_id));
end;
$$;
comment on function public.organization_email_confirmed(uuid) is 'Whether the business e-mail on the organization is confirmed. Requires org.manage.';

create function public.organization_email_link_start(p_user_id uuid, p_org_id uuid, p_token_hash bytea)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c_ttl   constant interval := interval '30 minutes';
  v_email text;
begin
  if p_user_id is null or p_org_id is null or p_token_hash is null or octet_length(p_token_hash) <> 32 then
    raise exception 'invalid e-mail link request' using errcode = '22023';
  end if;
  perform app._lock_org_actor(p_org_id, p_user_id);
  if not app.user_holds_org_manage(p_user_id, p_org_id) then
    raise exception 'permission required' using errcode = '42501';
  end if;
  -- the address is the one on the organization, never one the browser names
  select lower(btrim(o.contact_email)) into v_email from public.organizations o where o.id = p_org_id;
  if v_email is null or char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    return jsonb_build_object('status', 'no_email');
  end if;
  if app.organization_email_is_confirmed(p_org_id, v_email) then
    return jsonb_build_object('status', 'confirmed');
  end if;

  -- one request at a time per person, then per address, so the limits hold across tabs and accounts
  perform app.contact_user_lock(p_user_id);
  perform app.lock_email(v_email);
  if exists (select 1 from app.organization_email_links l where l.requested_by = p_user_id and l.created_at > now() - interval '60 seconds')
     or (select count(*) from app.organization_email_links l where l.requested_by = p_user_id and l.created_at > now() - interval '1 hour') >= 3
     or (select count(*) from app.organization_email_links l where l.email = v_email and l.created_at > now() - interval '1 hour') >= 3 then
    return jsonb_build_object('status', 'limited');
  end if;

  delete from app.organization_email_links l where l.organization_id = p_org_id and l.created_at < now() - interval '1 day';
  update app.organization_email_links l set expires_at = now() where l.organization_id = p_org_id and l.used_at is null and l.expires_at > now();
  insert into app.organization_email_links (token_hash, organization_id, email, requested_by, expires_at)
  values (p_token_hash, p_org_id, v_email, p_user_id, now() + c_ttl);
  insert into public.audit_log (actor_user_id, action, subject_type, subject_id, organization_id)
  values (p_user_id, 'organization.email_confirm_started', 'organization', p_org_id, p_org_id);
  return jsonb_build_object('status', 'sent', 'email', v_email);
end;
$$;
comment on function public.organization_email_link_start(uuid, uuid, bytea) is
  'service_role only. Opens a 30-minute link for the e-mail on the organization: sent (the server mails it) | confirmed | no_email | limited (one a minute, three an hour, per person and per address).';

create function public.organization_email_link_peek(p_user_id uuid, p_token_hash bytea)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_build_object('state', case when l.expires_at <= now() then 'expired' else 'valid' end, 'email', l.email)
      from app.organization_email_links l
      join public.organizations o on o.id = l.organization_id and lower(btrim(o.contact_email)) = l.email
     where l.token_hash = p_token_hash and l.used_at is null and app.user_holds_org_manage(p_user_id, l.organization_id)),
    jsonb_build_object('state', 'invalid'));
$$;
comment on function public.organization_email_link_peek(uuid, bytea) is
  'service_role only. What the page behind the link may show; writes nothing. Invalid for anyone who does not manage the organization, and once its e-mail changed.';

create function public.organization_email_link_confirm(p_user_id uuid, p_token_hash bytea)
returns text language plpgsql security definer set search_path = '' as $$
declare
  l app.organization_email_links%rowtype;
begin
  select * into l from app.organization_email_links x where x.token_hash = p_token_hash;
  if not found then
    return 'invalid';
  end if;
  perform app._lock_org_actor(l.organization_id, p_user_id);
  select * into l from app.organization_email_links x where x.token_hash = p_token_hash for update;
  if not found or l.used_at is not null or not app.user_holds_org_manage(p_user_id, l.organization_id)
     or not exists (select 1 from public.organizations o where o.id = l.organization_id and lower(btrim(o.contact_email)) = l.email) then
    return 'invalid';
  end if;
  if l.expires_at <= now() then
    return 'expired';
  end if;
  update app.organization_email_links x set used_at = now() where x.token_hash = p_token_hash;
  insert into app.organization_confirmed_emails (organization_id, email, confirmed_by) values (l.organization_id, l.email, p_user_id)
  on conflict (organization_id, email) do nothing;
  insert into public.audit_log (actor_user_id, action, subject_type, subject_id, organization_id)
  values (p_user_id, 'organization.email_confirmed', 'organization', l.organization_id, l.organization_id);
  return 'confirmed';
end;
$$;
comment on function public.organization_email_link_confirm(uuid, bytea) is
  'service_role only. The press on Confirm: confirmed | expired | invalid. A link works once, for someone who manages the organization, while the organization still has that e-mail.';

revoke all on function app.user_holds_org_manage(uuid, uuid), app.organization_email_is_confirmed(uuid, text), public.organization_email_confirmed(uuid),
  public.organization_email_link_start(uuid, uuid, bytea), public.organization_email_link_peek(uuid, bytea), public.organization_email_link_confirm(uuid, bytea)
  from public, anon, authenticated, service_role;
grant execute on function public.organization_email_confirmed(uuid) to authenticated;
grant execute on function public.organization_email_link_start(uuid, uuid, bytea), public.organization_email_link_peek(uuid, bytea),
  public.organization_email_link_confirm(uuid, bytea) to service_role;
