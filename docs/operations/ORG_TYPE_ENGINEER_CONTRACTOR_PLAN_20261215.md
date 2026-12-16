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

## Not done yet (needs CI or the owner)

- The hosted-DB governed plan: an entry in `scripts/hosted-db/acceptance-gate.mjs` `PLANS` (pending version, `preContract`, `postContract`, the measured `changed` list) and a `FORWARD_FIX` entry that pins the sha256 of `scripts/hosted-db/forward-fix/org-type-engineer-contractor-restore-previous.sql`. `changed` must be measured by a scratch proof on a CI runner (as for `marketplace-seller`), not guessed; add it once the CI result shows which objects the migration touched. Production and Acceptance are at 322 (latest `20261215100001`), so this is the only pending migration.
- Re-pointing the e2e specs (`frontend/e2e/**`) at the new names where they still assert URLs or labels.

## Recovery

`scripts/hosted-db/forward-fix/org-type-engineer-contractor-restore-previous.sql` renames the labels back and restores every rewritten function and constraint from the before-image. It RAISES (nothing changes) after a later migration or when text values were moved; in that case restore from the fresh backup taken before applying. Proof by CI is still to be added.

## Before applying

Take a fresh backup (text values and offer audience rows are rewritten), confirm Acceptance reports `engineer` / `contractor` after the apply with `select enum_range(null::public.organization_type)`, then deploy the frontend of this PR.
