# Plan: organization types `engineer` and `contractor` (prepared, NOT applied)

Status: prepared in this PR. Nothing has been applied to Acceptance or Production. Applying is the owner's step (database passwords are typed at the scripts' hidden prompt; the assistant never runs the apply scripts).

## What changes

| Before | After |
| --- | --- |
| `organization_type` value `design_office` | `engineer` |
| `organization_type` value `contractor_company` | `contractor` |

One migration: `supabase/migrations/20261216090001_org_type_engineer_contractor.sql`.

1. `ALTER TYPE ... RENAME VALUE` (keeps the type OID; columns, defaults, enum-typed CHECKs, RLS policies and index predicates follow by themselves; no row is rewritten).
2. Every function body in `public`/`app` that quotes an old label is rewritten with `pg_get_functiondef` + `CREATE OR REPLACE` (same technique as `20261015090022`, step 2e-bis; grants, owner, comment and signature are unchanged, so the function permission contract is the same: `supabase/permissions/20261216090001.json`).
3. Text values: the two organization-kind rows of `offer_audience_types` are merged into the persona rows `engineer` / `contractor` (`feed_ready` kept), offer targets are moved, and every text column named `*org_type` / `*organization_type` / `audience[_value]` is updated.
4. CHECK constraints over text columns are dropped and re-added rewritten.
5. A guard refuses to commit if any old label is still reachable from a function, constraint, policy, view, index or trigger.

Identifiers keep their old spelling (`app.guard_contractor_company_assignment`, `app.may_hold_contractor_company`, trigger `organizations_contractor_company_guard`): renaming them would change the permission contract for no benefit.

The before-image (function text, constraint text, counts of moved text values) is kept in `app.org_type_rename_log` for the forward-fix.

## Risks, stated plainly

- **Not run against a database by the author.** The sandbox had no Docker. The migration and `supabase/tests/486_org_type_engineer_contractor_test.sql` are exercised only by the CI `supabase-rls` gate; read that result before anything else.
- The dynamic rewrite replaces quoted literals only. A function that builds a label from parts (`'design_' || 'office'`) would be missed; the guard in step 5 checks the catalog but cannot see such a case.
- Frontend and database must go out together: the new frontend sends `engineer` / `contractor`, which the old enum refuses, and the old frontend sends the old names, which the new enum refuses. Apply the migration, then deploy the frontend immediately (the order used for every enum change in this repository).
- `ALTER TYPE ... RENAME VALUE` takes a short `ACCESS EXCLUSIVE` lock on the type's catalog rows only; no table rewrite.

## Governed plans (done in this PR)

- `org-type` (Acceptance, applied 2026-12-17) in `scripts/hosted-db/acceptance-gate.mjs`: 322 -> 323, pending `20261216090001`, contracts `20261215090001` -> `20261216090001`, no backup label (no table is rewritten; Production holds no text value with an old label, read-only count 2026-12-17).
- `prod-org-type` (Production) is **not** the same plan any more: PR #456 put four more migrations on `main` (`20261216100001` .. `20261216130001`, the plan `profile-addresses`), and `supabase db push` sends every unapplied local migration while the preflight needs `HEAD = origin/main`. So Production gets all five in one push: 322 -> 327, latest `20261215100001` -> `20261216130001`, contracts `20261215090001` -> `20261216130001`, `changed` = both plans' lists, recovery = the two forward-fixes in order (`profile-addresses`, then `org-type-engineer-contractor`).
- `changed` was measured by the `org-type-apply-proof` workflow on a CI runner (21 catalog keys: 9 functions, the enum, 4 CHECKs, the before-image table).
- `org-type-apply-proof` now rehearses the Production plan: it applies the five migrations on a database at Production's history, checks the catalog diff against the plan's list, checks both forward-fixes refuse after a later migration (and `org-type` once a text value was moved), then runs them in order and checks the exact pre-state catalog comes back. The `org-type` forward-fix ignores the four #456 migrations (they touch none of the objects it restores) and refuses on any other later one.

## Order of release (each step needs the owner's own GO)

1. Merge this PR. From then on `main` sends `engineer` / `contractor`; do NOT upload the frontend of `main` to Production before step 3.
2. Acceptance: `scripts/hosted-db/acceptance-preflight.sh org-type`, then `acceptance-apply.sh --plan org-type`; then deploy the preview frontend.
3. Production (after the profile-addresses plan is applied to Acceptance and tested there): `production-preflight.sh prod-org-type`, then `production-apply.sh --plan prod-org-type --sha <origin/main> --backup-label <pinned label>` (five migrations in one push); upload the matching frontend RIGHT AWAY and promote it. The frontend of `main` needs all five.
4. Between the apply and the promotion the OLD frontend sends the old labels and the renamed enum refuses them (new business registrations of those two types fail). Keep that gap to minutes.

## Recovery

`scripts/hosted-db/forward-fix/org-type-engineer-contractor-restore-previous.sql` renames the labels back and restores every rewritten function and constraint from the before-image. It RAISES (nothing changes) after a later migration or when text values were moved; in that case restore from the fresh backup taken before applying. Proof by CI is still to be added.

## Before applying

Take a fresh backup (text values and offer audience rows are rewritten), confirm Acceptance reports `engineer` / `contractor` after the apply with `select enum_range(null::public.organization_type)`, then deploy the frontend of this PR.
