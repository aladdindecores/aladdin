# Seller product page: video position and product colours - Production apply plan - 2026-12-15

Status: **not applied** to Acceptance, **not applied** to Production. Every step that writes needs the owner's own GO and the owner's own database password (the scripts ask for it, hidden; an agent never holds it).

Migrations `20261214100001` (video position) and `20261214110001` (product colours), PR #436. Plan `prod-marketplace-media-colors` (318 -> 320). It runs **after** `prod-marketplace-seller`
(`MARKETPLACE_SELLER_PRODUCTION_PLAN_20261213.md`): Production must already be at 318. Four new authenticated-only RPCs, two columns (`marketplace_product_videos.position`,
`marketplace_products.color_items`) and two CHECK constraints. Expand-only; no stored value is rewritten, so no fresh backup is required. The frontend that is live today keeps working after the apply.

The new frontend saves colours and video position through these RPCs: apply the migrations **before** the frontend of PR #436 goes live.

## Recovery

The forward-fix `scripts/hosted-db/forward-fix/marketplace-media-colors-restore-previous.sql`, applied as a new migration. It refuses after a later migration, once any product has a
colour saved, or once any video has been given a position. Rolling the frontend back needs no database change. Production is also backed up daily. This plan has no scratch proof yet
(`marketplace-media-colors-scratch-proof.mjs` is not written); the `changed` list and the forward-fix were checked by review and by the plan test only.

## Apply

1. Merge PR #436 (CI green). Then, from a clean checkout equal to `origin/main`:
2. Acceptance: `supabase db push` against Acceptance (same route as the seller migrations; owner enters the password).
3. Production, in PowerShell with Git Bash:

```powershell
& "C:\Program Files\Git\bin\bash.exe" scripts/hosted-db/production-preflight.sh prod-marketplace-media-colors
```

```powershell
& "C:\Program Files\Git\bin\bash.exe" scripts/hosted-db/production-apply.sh --plan prod-marketplace-media-colors --sha (git rev-parse origin/main) --backup-label aladdin-production-20261212T143007Z
```

Then upload the frontend of the same commit, check it at 0%, and promote by hand.
