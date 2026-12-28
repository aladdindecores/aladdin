-- migration-policy: destructive-reviewed - drops the empty pre-R2 table; R2 (20261030090001/2) replaced it and no code, function, view or foreign key uses it
--
-- RF-001 (issue #135, docs/operations/RELEASE_FOLLOWUPS.md): the contract step of public.phone_verification_challenges, created by 20261028090001.
-- Applied to each environment only with the owner's approval. Production: the manual plan prod-retire-legacy-challenges (scripts/hosted-db), because
-- the Database Migrations workflow refuses a migration that removes data.
--
-- The guard below makes a premature run fail loudly instead of breaking sign-ups: it refuses while codes were issued in the last hour (an older
-- build is still handing them out) and cascades nothing.
do $$
declare
  v_recent boolean := false;
begin
  -- A project that never had 20261028090001 has no such table: nothing to guard, nothing to drop.
  if to_regclass('public.phone_verification_challenges') is not null then
    execute 'select exists (select 1 from public.phone_verification_challenges where created_at > now() - interval ''1 hour'')' into v_recent;
  end if;
  if v_recent then
    raise exception 'refusing to drop public.phone_verification_challenges: codes were issued in the last hour, so a build that still uses it is serving traffic';
  end if;
end
$$;

-- Plain DROP, no CASCADE: if anything unexpected depends on the table the migration fails instead of taking the dependent with it.
drop table if exists public.phone_verification_challenges;
