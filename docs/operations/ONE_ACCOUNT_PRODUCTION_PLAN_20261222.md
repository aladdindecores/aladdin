# Production plan `prod-one-account` (333 -> 341)

Status 2026-12-22: **built, not applied.** Production (`kkpkgjrweysgvhvkhzun`) is at 333 / `20261218140001` (read 2026-12-19; nothing applied since). Applying it is the owner's step with a fresh backup and an explicit GO.

## What it pushes

ONE plain `db push` of eight migrations, in version order (the order Acceptance took them):

| # | Version | What |
|---|---------|------|
| 1 | `20261220090001` | one business record: Arabic + English names, owner's name path, contact number (plan 1B-1) |
| 2 | `20261220100001` | subscription plans: seven tables, admin RPCs, `plans_published()` (PR #479) |
| 3-7 | `20261221090001` .. `090005` | confirmed numbers (business, person), business checkout, business WhatsApp number, business completion (plan 1B-2) |
| 8 | `20261221100001` | audit of a confirmed number another account already holds (PR #505) |

Why one push and plans in the middle: `db push` cannot put `20261220100001` after `20261221100001` without `--include-all`, which this repo never uses. Version order is also exactly what Acceptance proved.

## Preconditions

1. PR #479 (plans) is merged into `main`, then this plan's PR. The preflight needs HEAD = `origin/main` and refuses when `main` has a migration the plan does not list.
2. `ONE_ACCOUNT_CHANGED` in `scripts/hosted-db/acceptance-gate.mjs` holds the list MEASURED by the workflow `one-account-apply-proof` (still empty on the first commit; the plan test fails until it is pasted).
3. A fresh Production snapshot at 333 or later is taken, restore-tested (`RESULT: PASS`) and pinned in `PRODUCTION_RESTORE_VERIFIED_SNAPSHOTS` (own PR). The plan has `freshBackup: true`.

## Run (owner)

```
bash scripts/hosted-db/production-preflight.sh prod-one-account        # read-only
bash scripts/hosted-db/production-apply.sh --plan prod-one-account --sha <origin/main sha> --backup-label aladdin-production-<UTC stamp>
```

Afterwards run `scripts/hosted-db/one-account-smoke.sql` (read-only). Expected: `applied_migrations` 341, `latest_migration` `20261221100001`, `new_tables` 9, `tables_without_rls` `[]`, the three triggers present, every `grant_ok` true, `duplicate_audit_fn_public` false. (Read back on Acceptance at 341 on 2026-12-22: all of this held.)

## Recovery

**Snapshot restore only (no forward-fix).** The migrations add nine tables that fill with real data soon after the push, so a function-level undo would be partial and a restore of the pinned snapshot is the honest rollback. A restore loses every Production write after the snapshot. Do not promote the matching frontend before the push, and do not leave the new frontend live if the push is undone.

## Order of the frontend

Upload the frontend of the same commit after the push, check it at 0%, then promote by hand. The one-account frontend calls functions that do not exist before the push.

## Not covered

No Production data is touched by the migrations themselves (no row rewrite). No change to `SITE_MEDIA_UPLOAD_ENABLED` or any other flag.
