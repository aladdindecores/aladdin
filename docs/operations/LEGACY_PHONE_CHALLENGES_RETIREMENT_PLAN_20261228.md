# Retiring `public.phone_verification_challenges` (RF-001, issue #135)

Migration `20261228090001`. It drops the pre-R2 code table that nothing reads or writes. **The DROP is permanent**; the table held only short-lived one-time codes.

## Order
1. **Payments first.** `prod-marketplace-payments` (or the `Database Migrations` run that applies `20261225090001`) must be on Production. While both are pending, the workflow refuses the whole batch and the payments plan refuses the extra migration: apply payments from the commit before this change, or before merging it.
2. **Acceptance**, with the owner's approval: `Database Migrations` applies it once `ACCEPTANCE_DB_URL` is set.
3. **Production**, with a separate approval, manual plan (344 -> 345):
   `bash scripts/hosted-db/production-preflight.sh prod-retire-legacy-challenges` then
   `bash scripts/hosted-db/production-apply.sh --plan prod-retire-legacy-challenges --sha <origin/main> --backup-label <pinned label>`
4. Run the readiness SQL on both (`legacy_table_exists=false`), tick the boxes in [RELEASE_FOLLOWUPS.md](RELEASE_FOLLOWUPS.md) and close issue #135.

## Readiness on 2026-12-28 (read-only)
| | Acceptance | Production |
|---|---|---|
| Table exists, rows | yes, 0 | yes, 0 |
| Dependents (keys, views, functions) | none | none |
| R2 installed and switched on | yes | yes |
| R2 sign-up grants, last 7 days | **0** | 2 |
| `safe_to_promote` | **false** | true |

Acceptance fails only for lack of a recent sign-up: complete one mobile sign-up on the preview, or the owner waives that condition. The owner also attests that no pre-R2 preview version is still a rollback target.

## Recovery
`scripts/hosted-db/forward-fix/retire-legacy-challenges-restore-previous.sql` recreates the empty table. Proven on a throwaway local database: the drop removes only this table, its indexes, constraints and grants; after the forward-fix the catalog fingerprint equals the original.
