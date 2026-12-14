# Seller page, showroom cover and product WhatsApp contact: Production apply plan - 2026-12-13

Status: **applied to Acceptance** (2026-12-13, history 318, with `supabase db push`, outside `acceptance-apply.sh`), **not applied** to Production. Every step that writes needs the owner's own GO.

Migrations `20261213110001`, `20261213120001`, `20261213130001` (PR #433). Plan `prod-marketplace-seller` (315 -> 318). One public read and the
organization media resolver are replaced, six RPCs, a guard trigger and two columns are added. No stored value is rewritten. The frontend that is live
today keeps working after the apply.

Once the new frontend is live, a showroom's registered WhatsApp number is shown on its public product pages, whatever `show_whatsapp` says (owner decision 2026-12-13).

## Recovery

The forward-fix `scripts/hosted-db/forward-fix/marketplace-seller-restore-previous.sql`, applied as a new migration. It refuses once any showroom cover
was uploaded or after a later migration; rolling the frontend back needs no database change. The `--backup-label` below is a historical restore-tested
snapshot that the script requires, **not** a current recovery point. Production is also backed up daily.

## Apply

From a clean checkout equal to `origin/main`, in PowerShell with Git Bash:

```powershell
& "C:\Program Files\Git\bin\bash.exe" scripts/hosted-db/production-preflight.sh prod-marketplace-seller
```

```powershell
& "C:\Program Files\Git\bin\bash.exe" scripts/hosted-db/production-apply.sh --plan prod-marketplace-seller --sha (git rev-parse origin/main) --backup-label aladdin-production-20261212T143007Z
```

Then upload the frontend of the same commit, check it at 0%, and promote by hand.
