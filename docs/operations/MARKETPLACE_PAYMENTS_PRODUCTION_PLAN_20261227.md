# Production plan: payments foundation (`prod-marketplace-payments`)

Applies `20261225090001_marketplace_payments_foundation` (ADR-0046, stage 1) to Production: 343 -> 344 migrations. **Not applied yet.** Only the owner runs it.

## What changes

Two permissions (`marketplace_payments.view`, `.manage`) and their role rows, the settings table with one start row, the two ledger tables and their functions.
No existing row or object changes. No money is collected: checkout and orders are unchanged. The start values include a 5% commission that is an example, not a
decided rate.

## Recovery

`scripts/hosted-db/forward-fix/marketplace-payments-remove.sql` drops the new functions and tables. It refuses after a later migration, a saved settings version or
a ledger row. The two permission keys stay (locked role rows cannot be removed). No fresh snapshot is required, as for `prod-org-type`: nothing existing is rewritten.

Proof: on a throwaway local Postgres with stub versions of the objects the migration depends on, apply then forward-fix gave back the identical catalog, and the
list of changed objects in `acceptance-gate.mjs` was measured there. It was not replayed on the full 343-migration history; the post-push catalog diff checks that.

## Run (owner)

From a clean checkout of `origin/main`:

```bash
bash scripts/hosted-db/production-preflight.sh prod-marketplace-payments
bash scripts/hosted-db/production-apply.sh --plan prod-marketplace-payments --sha <full origin/main SHA> --backup-label <pinned label>
```

`--backup-label` must be a pinned restore-verified Production snapshot (`aladdin-production-20261222T095352Z`). It is a reference; this plan does not need a new one.
Both commands ask for the Production database password; the apply also asks you to type `APPLY prod-marketplace-payments TO PRODUCTION`.
