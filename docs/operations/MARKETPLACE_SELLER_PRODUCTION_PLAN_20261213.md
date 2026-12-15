# Seller page, showroom cover and product WhatsApp contact: Production apply plan - 2026-12-13

Status: the first three **applied to Acceptance** (2026-12-13, history 318, with `supabase db push`, outside `acceptance-apply.sh`); the two of PR #436 are **not applied** to Acceptance; **nothing applied** to Production. Acceptance now needs a plain `supabase db push` for the two newer ones (318 -> 320; the owner enters the password). Every step that writes needs the owner's own GO.

Migrations `20261213110001`, `20261213120001`, `20261213130001` (PR #433) and, since 2026-12-15, `20261214100001` (video position) and `20261214110001` (product colours) (PR #436). They are ONE plan, `prod-marketplace-seller` (315 -> 320), because `db push` cannot split what main has pending. The two newer ones add four authenticated-only RPCs, two columns and two CHECK constraints, expand-only. Apply them **before** the frontend of PR #436 goes live: it saves colours and the video position through them. One public read and the
organization media resolver are replaced, six RPCs, a guard trigger and two columns are added. No stored value is rewritten. The frontend that is live
today keeps working after the apply.

Once the new frontend is live, a showroom's registered WhatsApp number is shown on its public product pages, whatever `show_whatsapp` says (owner decision 2026-12-13).

## Recovery

Two forward-fixes, applied as new migrations, **in this order**: first `forward-fix/marketplace-media-colors-restore-previous.sql` (drops the four RPCs, two columns, two CHECKs; refuses once a colour is saved or a video placed), then `forward-fix/marketplace-seller-restore-previous.sql`. It refuses once any showroom cover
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
