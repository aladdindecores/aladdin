# Subscription plans: Production apply plan (2026-12-21)

Status: PLAN ONLY. Nothing here was run against Production (`kkpkgjrweysgvhvkhzun`). Every step needs the owner's separate explicit GO.

## What is applied where

| | History | Latest | Subscription plans |
|---|---|---|---|
| Acceptance `nxossqhdfltcqdwvbewi` | 335 | `20261220100001` | applied (history row renamed from `20261219100001`), draft published by the owner |
| Production | 333 (per `RUNTIME_STATE.md`, 2026-12-19) | `20261218140001` | absent |

Re-read Production's history before anything else; the numbers above are from the repository records, not from a live read.

## The thing that changes the plan

`supabase db push` sends EVERY unapplied local migration. Production is missing two of them, not one:

1. `20261220090001_one_account_business_single_source.sql` (PR #487, another session's work: business name in one place, `organization_name_set`, `my_account_basics` fallback). Its permission contract was written by hand and has not been compared with a database.
2. `20261220100001_subscription_plans.sql` (this PR).

So "apply plans to Production" is really "Production 333 -> 335". The first migration is not mine to release. Decision 1 below.

## Owner decisions needed

1. **Release both in one push, or hold the plans?** Options: (a) one push of both, after the one-account migration has been checked for Production; (b) wait until the one-account release has gone to Production on its own, then push only the plans migration (Production 334 -> 335). (b) is the safer order and costs only a wait. Recommended: (b).
2. **Who runs it:** the owner runs `production-apply.sh` (it asks for the database password and a typed confirmation); I do not.
3. **Backup:** a restore-verified Production snapshot taken at history >= 333 (the label pinned in `PRODUCTION_RESTORE_VERIFIED_SNAPSHOTS`, `acceptance-gate.mjs`) is required; the script refuses any other label.

## What I still have to build (none of it exists yet)

All of this lands in PR #479 so the plan is reviewed with the migration.

1. `acceptance-gate.mjs`: `PLANS["subscription-plans"]` and `PLANS["prod-subscription-plans"]` (target `production`), with `applied`, `latest`, `pending: ["20261220100001"]`, `preContract` (the previous newest contract, `20261220090001` under option b) and `postContract: "20261220100001"`.
2. `changed` list: the objects the migration adds, to be MEASURED by a scratch-proof run on a CI runner (as `account-approval-scratch-proof.mjs` did), not written by hand. Expected: 7 tables, `public.plans_published`, five `public.admin_plans*` functions, six `app.plans_*` helpers, two permissions (`plans.view`, `plans.manage`).
3. Forward-fix `forward-fix/subscription-plans-remove.sql` (sha256 pinned in `FORWARD_FIX`): drops the functions, tables and the two permission rows. It must refuse (RAISE, nothing changed) after a later migration. It destroys plan content, so after a publish the only way back for that content is the backup.
4. `scripts/hosted-db/subscription-plans-prod-plan.test.mjs` (pins the list above, like `admin-users-location-prod-plan.test.mjs`), and the new plan names added to `production-apply.sh` and `production-preflight.sh`.
5. A smoke SQL (read-only) run before and after the push: the seven tables exist with RLS on, `anon` can execute only `plans_published`, which returns null while nothing is published.
6. Wiring the apply-proof workflow the other plans have, so a CI runner proves the migration applies on top of Production's exact history.

## Run order (owner)

1. Merge decision for the one-account release first (decision 1).
2. Fresh restore-verified Production backup; pin its label.
3. `bash scripts/hosted-db/production-apply.sh --plan prod-subscription-plans --sha <full origin/main sha> --backup-label aladdin-production-<UTC>`: pre checks (history, dry run, permissions vs the pre contract, counts, structure, catalog fingerprint), typed confirmation, one plain `db push`, post checks (history, permissions vs the post contract, catalog diff equals `changed`). Never `--include-all`, `repair` or `reset`.
4. Merge PR #479 only after step 3 passes, so the deployed code never meets missing tables. `/plans` shows nothing until a Super Admin publishes a draft; publishing on Production is a separate content decision.

## If it fails

- Before the push: nothing changed.
- After the push started: do not retry. Read `supabase migration list --linked`, then the forward-fix or the backup (owner decision).
- Known: a Management API drop can fail the script AFTER a good push (seen on 2026-12-16); verify with `verify-permissions-readonly.sh production <version>` before assuming damage.
