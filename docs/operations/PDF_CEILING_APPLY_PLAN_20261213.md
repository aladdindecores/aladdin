# Product PDF ceiling 60 MiB: apply plan (312 -> 313) - 2026-12-13

Status: **not applied** to Acceptance or Production. Every step that writes needs the owner's own GO.

One migration, `20261213090001` (ADR-0044): two functions replaced and one CHECK constraint re-created; no row is rewritten.
Plans in [`acceptance-gate.mjs`](../../scripts/hosted-db/acceptance-gate.mjs): `pdf-ceiling` (Acceptance) and `prod-pdf-ceiling` (Production).
Recovery: the forward-fix `scripts/hosted-db/forward-fix/pdf-ceiling-restore-previous.sql` (refused while a stored PDF limit is above 25 MiB).

Run from a clean checkout equal to `origin/main`, after the pull request is merged.

1. Acceptance, read-only check, then apply:
   ```powershell
   & "C:\Program Files\Git\bin\bash.exe" scripts/hosted-db/acceptance-preflight.sh pdf-ceiling
   ```
   ```powershell
   & "C:\Program Files\Git\bin\bash.exe" scripts/hosted-db/acceptance-apply.sh --plan pdf-ceiling --sha (git rev-parse origin/main)
   ```
2. With the matching frontend on Acceptance, set the limit to 60 on `/admin/media-limits`, upload a PDF close to 60 MB and open it as a buyer.
3. Production, only after step 2 passes. The apply script requires a pinned snapshot label; it is a historical reference here, not the recovery.
   ```powershell
   & "C:\Program Files\Git\bin\bash.exe" scripts/hosted-db/production-preflight.sh prod-pdf-ceiling
   ```
   ```powershell
   & "C:\Program Files\Git\bin\bash.exe" scripts/hosted-db/production-apply.sh --plan prod-pdf-ceiling --sha (git rev-parse origin/main) --backup-label aladdin-production-20261212T143007Z
   ```
4. Upload the matching frontend, check it at 0%, promote by hand, then set the limit.
