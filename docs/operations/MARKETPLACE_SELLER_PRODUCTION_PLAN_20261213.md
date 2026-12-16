# Product video position and product colours: Production apply plan - 2026-12-13, rewritten 2026-12-16

Status: **nothing of this plan is applied to Production** (history 318, latest `20261213130001`: the three migrations of PR #433 are already there). Acceptance holds all four (history 322). Every step that writes needs the owner's own GO.

Plan `prod-marketplace-seller` (318 -> 322), pushed together because `db push` cannot split what main has pending:

| Migration | What it adds |
| --- | --- |
| `20261214100001` | video position: two RPCs, one column, one CHECK |
| `20261214110001` | product colours: two RPCs, one column, one CHECK |
| `20261215090001` | the audit action `product.colors_set` (without it saving colours fails) |
| `20261215100001` | 50 colour options of the library (data only) |

Expand-only: no stored value is rewritten, and the frontend that is live today keeps working after the apply. Apply **before** a frontend that saves colours or the video position goes live.

**Apply before any newer migration lands on main** (PR #449 carries one): the gate accepts exactly these four as pending, so a fifth needs this plan updated first.

## Recovery

`scripts/hosted-db/forward-fix/marketplace-media-colors-library-restore-previous.sql`, applied as a new migration. It drops the four RPCs, two columns and two CHECKs; it refuses once a colour is saved, a video is placed, or a later migration is applied. The audit action and the colour options stay (harmless). Rolling the frontend back needs no database change.

The `--backup-label` below is a historical restore-tested snapshot that the script requires, **not** a current recovery point. Production is also backed up daily.

## Apply

From a clean checkout equal to `origin/main`, in PowerShell:

```powershell
& "C:\Program Files\Git\bin\bash.exe" scripts/hosted-db/production-preflight.sh prod-marketplace-seller
```

```powershell
& "C:\Program Files\Git\bin\bash.exe" scripts/hosted-db/production-apply.sh --plan prod-marketplace-seller --sha (git rev-parse origin/main) --backup-label aladdin-production-20261212T143007Z
```

Then upload the frontend of the same commit, check it at 0%, and promote by hand.
