-- ===========================================================================
-- An organization confirms its numbers by WhatsApp code (one account 1B-2).
--
-- Same authority as phone_verification_start/verify (20261030090001): the same
-- config switch, user lock, limits, challenge table and "MAC only" rule. What
-- differs is what a success writes: a row saying THIS ORGANIZATION proved THIS
-- NUMBER. It never writes profiles, so a confirmed business number is not a
-- sign-in method.
--
-- Who may ask: an active member holding org.manage or branch.manage, re-checked
-- at start and again at verify, under the organization actor lock.
--
-- The owner's own verified sign-in mobile counts without a new code.
--
-- New migration only; no row is changed or deleted.
-- ===========================================================================

create table app.organization_confirmed_phones (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  phone_e164      text not null check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  confirmed_by    uuid references public.users (id) on delete set null,
  confirmed_at    timestamptz not null default clock_timestamp(),
  primary key (organization_id, phone_e164)
);
alter table app.organization_confirmed_phones enable row level security;
revoke all on app.organization_confirmed_phones from public, anon, authenticated, service_role;
comment on table app.organization_confirmed_phones is
  'Numbers an organization proved by code. Written only by public.phone_verification_verify_org; never a sign-in method.';

alter table app.phone_verification_challenges
  add column organization_id uuid references public.organizations (id) on delete cascade;
alter table app.phone_verification_challenges drop constraint ck_pvc_purpose, drop constraint ck_pvc_subject;
alter table app.phone_verification_challenges
  add constraint ck_pvc_purpose check (purpose in ('primary_proof', 'signup_proof', 'business_proof')),
  add constraint ck_pvc_subject check (
       (purpose in ('primary_proof', 'business_proof') and user_id is not null and registration_id is null)
    or (purpose = 'signup_proof'                       and user_id is null     and registration_id is not null)),
  add constraint ck_pvc_organization check ((purpose = 'business_proof') = (organization_id is not null));

-- The caller's own capability, for a server-authenticated user id (app.has_capability reads auth.uid()).
create function app.user_manages_organization(p_user_id uuid, p_org_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from public.memberships m
      join public.membership_capabilities c on c.membership_id = m.id
      join public.users u on u.id = m.user_id and u.status in ('active', 'pending_verification')
      join public.organizations o on o.id = m.organization_id and o.deleted_at is null and o.status <> 'suspended'
     where m.user_id = p_user_id and m.organization_id = p_org_id and m.status = 'active'
       and c.capability_key in ('org.manage', 'branch.manage'));
$$;
revoke all on function app.user_manages_organization(uuid, uuid) from public, anon, authenticated, service_role;

create function app.organization_phone_is_confirmed(p_org uuid, p_e164 text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.organization_confirmed_phones x where x.organization_id = p_org and x.phone_e164 = p_e164)
      or exists (
        select 1
          from public.memberships m
          join public.membership_capabilities c on c.membership_id = m.id and c.capability_key = 'org.manage'
          join public.users u on u.id = m.user_id and u.status not in ('suspended', 'deactivated')
          join public.profiles p on p.user_id = m.user_id and p.deleted_at is null
         where m.organization_id = p_org and m.status = 'active'
           and p.phone_e164 = p_e164 and p.phone_verified_at is not null);
$$;
revoke all on function app.organization_phone_is_confirmed(uuid, text) from public, anon, authenticated, service_role;

create function public.organization_confirmed_phones(p_org_id uuid)
returns text[] language plpgsql stable security definer set search_path = '' as $$
begin
  if not (app.has_capability(p_org_id, 'org.manage') or app.has_capability(p_org_id, 'branch.manage')) then
    raise exception 'permission required' using errcode = '42501';
  end if;
  return array(
    select x.phone_e164 from app.organization_confirmed_phones x where x.organization_id = p_org_id
    union
    select p.phone_e164
      from public.memberships m
      join public.membership_capabilities c on c.membership_id = m.id and c.capability_key = 'org.manage'
      join public.users u on u.id = m.user_id and u.status not in ('suspended', 'deactivated')
      join public.profiles p on p.user_id = m.user_id and p.deleted_at is null
     where m.organization_id = p_org_id and m.status = 'active'
       and p.phone_e164 is not null and p.phone_verified_at is not null
       -- an owner's sign-in number is private: only its holder reads it, unless it is already the business number
       and (p.user_id = (select auth.uid())
            or p.phone_e164 = (select o.contact_phone from public.organizations o where o.id = p_org_id)));
end;
$$;
revoke all on function public.organization_confirmed_phones(uuid) from public, anon, authenticated, service_role;
grant execute on function public.organization_confirmed_phones(uuid) to authenticated;
comment on function public.organization_confirmed_phones(uuid) is
  'The numbers this organization may use: those it confirmed by code, and a verified sign-in mobile of an owner when the caller holds it or it is already the business number. Requires org.manage or branch.manage.';

-- START ----------------------------------------------------------------------
create function public.phone_verification_start_org(p_user_id uuid, p_org_id uuid, p_phone text, p_challenge_id uuid, p_kid text, p_code_mac text, p_ip_key text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  cfg      app.phone_verification_config;
  v_now    timestamptz := clock_timestamp();
  v_last   timestamptz;
  v_n_hour integer;
  v_n_day  integer;
  v_old_h  timestamptz;
  v_exp    timestamptz;
begin
  if p_user_id is null or p_org_id is null or p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$' or p_challenge_id is null
     or p_kid is null or p_kid !~ '^[A-Za-z0-9_-]{1,32}$' or p_code_mac is null or p_code_mac !~ '^[a-f0-9]{64}$'
     or p_ip_key is null or p_ip_key !~ '^[a-f0-9]{64}$' then
    raise exception 'invalid verification request' using errcode = '22023';
  end if;

  select * into cfg from app.phone_verification_config;
  if not cfg.enabled then return jsonb_build_object('status', 'unavailable'); end if;

  perform app.phone_verification_user_lock(p_user_id);                                   -- (1)
  perform app._lock_org_actor(p_org_id, p_user_id);                                      -- (2) freezes the capability
  if not app.user_manages_organization(p_user_id, p_org_id) then
    return jsonb_build_object('status', 'unavailable');
  end if;
  -- "Already confirmed" is what the caller may learn: a number the business confirmed, the caller's own verified sign-in
  -- number, or an owner's number that is already the business number. Another owner's private sign-in number is not
  -- revealed (it simply gets a code like any unconfirmed number).
  if exists (select 1 from app.organization_confirmed_phones x where x.organization_id = p_org_id and x.phone_e164 = p_phone)
     or exists (select 1 from public.profiles p where p.user_id = p_user_id and p.deleted_at is null
                   and p.phone_e164 = p_phone and p.phone_verified_at is not null)
     or (p_phone = (select o.contact_phone from public.organizations o where o.id = p_org_id)
         and app.organization_phone_is_confirmed(p_org_id, p_phone)) then
    return jsonb_build_object('status', 'already_verified');
  end if;

  -- Per-account limits: shared with the sign-in number's challenges, so a second purpose buys no extra sends.
  select max(created_at) into v_last from app.phone_verification_challenges where user_id = p_user_id;
  if v_last is not null and v_last > v_now - cfg.resend_cooldown then
    return jsonb_build_object('status', 'rate_limited', 'retry_after_seconds', ceil(extract(epoch from (v_last + cfg.resend_cooldown - v_now)))::integer);
  end if;
  select count(*), min(created_at) into v_n_hour, v_old_h from app.phone_verification_challenges where user_id = p_user_id and created_at > v_now - interval '1 hour';
  if v_n_hour >= cfg.user_hourly_starts then
    return jsonb_build_object('status', 'rate_limited', 'retry_after_seconds', greatest(1, ceil(extract(epoch from (v_old_h + interval '1 hour' - v_now)))::integer));
  end if;
  select count(*) into v_n_day from app.phone_verification_challenges where user_id = p_user_id and created_at > v_now - interval '1 day';
  if v_n_day >= cfg.user_daily_starts then
    return jsonb_build_object('status', 'rate_limited', 'retry_after_seconds', 3600);
  end if;
  if app.phone_verification_ip_bump('start', p_ip_key, interval '1 hour') > cfg.ip_hourly_starts then   -- (4) leaf
    return jsonb_build_object('status', 'rate_limited', 'retry_after_seconds', 600);
  end if;

  update app.phone_verification_challenges                                               -- (3)
     set invalidated_at = v_now, invalidated_why = 'superseded'
   where user_id = p_user_id and purpose = 'business_proof' and consumed_at is null and invalidated_at is null;

  v_exp := v_now + cfg.challenge_ttl;
  insert into app.phone_verification_challenges (id, user_id, purpose, organization_id, phone_e164, kid, code_mac, created_at, expires_at)
  values (p_challenge_id, p_user_id, 'business_proof', p_org_id, p_phone, p_kid, decode(p_code_mac, 'hex'), v_now, v_exp);

  insert into public.audit_log (actor_user_id, action, subject_type, subject_id, organization_id, metadata)
  values (p_user_id, 'phone_verification.started', 'user', p_user_id, p_org_id, jsonb_build_object('purpose', 'business_proof'));

  return jsonb_build_object('status', 'challenge_created', 'challenge_id', p_challenge_id, 'expires_at', v_exp,
                            'resend_available_at', v_now + cfg.resend_cooldown, 'phone_e164', p_phone);
end;
$$;
revoke all on function public.phone_verification_start_org(uuid, uuid, text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.phone_verification_start_org(uuid, uuid, text, uuid, text, text, text) to service_role;
comment on function public.phone_verification_start_org(uuid, uuid, text, uuid, text, text, text) is
  'service_role only. Opens a challenge proving that an organization the server-authenticated user manages holds p_phone. Same limits and outcomes as phone_verification_start.';

-- VERIFY ---------------------------------------------------------------------
create function public.phone_verification_verify_org(p_user_id uuid, p_org_id uuid, p_challenge_id uuid, p_candidates jsonb, p_ip_key text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  cfg     app.phone_verification_config;
  v_now   timestamptz := clock_timestamp();
  c       app.phone_verification_challenges;
  v_cand  bytea;
  v_ok    boolean := false;
  v_fails integer;
  k       text;
begin
  if p_user_id is null or p_org_id is null or p_challenge_id is null or p_ip_key is null or p_ip_key !~ '^[a-f0-9]{64}$'
     or p_candidates is null or jsonb_typeof(p_candidates) <> 'object' or (select count(*) from jsonb_object_keys(p_candidates)) not between 1 and 3 then
    raise exception 'invalid verification request' using errcode = '22023';
  end if;
  for k in select jsonb_object_keys(p_candidates) loop
    if k !~ '^[A-Za-z0-9_-]{1,32}$' or jsonb_typeof(p_candidates -> k) <> 'string' or (p_candidates ->> k) !~ '^[a-f0-9]{64}$' then
      raise exception 'invalid verification request' using errcode = '22023';
    end if;
  end loop;

  select * into cfg from app.phone_verification_config;
  if not cfg.enabled then return jsonb_build_object('status', 'unavailable'); end if;

  select b.attempts into v_fails from app.phone_verification_ip_buckets b
   where b.action = 'fail' and b.ip_key = p_ip_key and b.window_start > v_now - interval '15 minutes';
  if coalesce(v_fails, 0) >= cfg.ip_failures_15m then
    return jsonb_build_object('status', 'rate_limited', 'retry_after_seconds', 900);
  end if;

  perform app.phone_verification_user_lock(p_user_id);                                   -- (1)
  perform app._lock_org_actor(p_org_id, p_user_id);                                      -- (2)

  <<attempt>>
  loop   -- single pass; `exit attempt` is the one generic failure exit
    if not app.user_manages_organization(p_user_id, p_org_id) then exit attempt; end if;

    select * into c from app.phone_verification_challenges ch                            -- (3)
     where ch.id = p_challenge_id and ch.user_id = p_user_id and ch.purpose = 'business_proof'
       and ch.organization_id = p_org_id for update;
    if not found then exit attempt; end if;
    if c.consumed_at is not null or c.invalidated_at is not null then exit attempt; end if;
    if c.expires_at <= v_now then
      update app.phone_verification_challenges set invalidated_at = v_now, invalidated_why = 'expired' where id = c.id;
      exit attempt;
    end if;

    v_cand := case when jsonb_typeof(p_candidates -> c.kid) = 'string' then decode(p_candidates ->> c.kid, 'hex') end;
    if v_cand is null or v_cand is distinct from c.code_mac then
      update app.phone_verification_challenges
         set attempts = attempts + 1,
             invalidated_at  = case when attempts + 1 >= cfg.max_attempts then v_now end,
             invalidated_why = case when attempts + 1 >= cfg.max_attempts then 'too_many_attempts' end
       where id = c.id;
      exit attempt;
    end if;

    update app.phone_verification_challenges set consumed_at = v_now where id = c.id;
    insert into app.organization_confirmed_phones (organization_id, phone_e164, confirmed_by, confirmed_at)
    values (p_org_id, c.phone_e164, p_user_id, v_now)
    on conflict (organization_id, phone_e164) do nothing;
    insert into public.audit_log (actor_user_id, action, subject_type, subject_id, organization_id, metadata)
    values (p_user_id, 'phone_verification.completed', 'user', p_user_id, p_org_id, jsonb_build_object('purpose', 'business_proof', 'channel', 'whatsapp'));
    v_ok := true;
    exit attempt;
  end loop;

  if v_ok then return jsonb_build_object('status', 'verified'); end if;
  perform app.phone_verification_ip_bump('fail', p_ip_key, interval '15 minutes');       -- (4) leaf
  return jsonb_build_object('status', 'invalid');
end;
$$;
revoke all on function public.phone_verification_verify_org(uuid, uuid, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.phone_verification_verify_org(uuid, uuid, uuid, jsonb, text) to service_role;
comment on function public.phone_verification_verify_org(uuid, uuid, uuid, jsonb, text) is
  'service_role only. Verifies an organization challenge and records the confirmed number. Writes nothing on profiles. Every failure is the single generic status invalid.';
