# Product PDF ceiling 60 MiB: apply plan - 2026-12-13

Status: **not applied** to Acceptance or Production. Every step that writes needs the owner's own GO.

One migration, `20261213090001` (ADR-0044): two functions replaced and one CHECK constraint re-created; no row is rewritten.
Plan `pdf-ceiling` in [`acceptance-gate.mjs`](../../scripts/hosted-db/acceptance-gate.mjs) (Acceptance, 314 -> 315). Acceptance already holds the later
personal migrations `20261213100001`/`100002` (PR #428), so this is a reviewed out-of-order push (`--include-all`); the scripts do that themselves.
Recovery: the forward-fix `scripts/hosted-db/forward-fix/pdf-ceiling-restore-previous.sql` (refused while a stored PDF limit is above 25 MiB).

**Production is not ready.** It is at 312 and `main` now has three pending migrations: this one and the two personal ones, one of which opens
Personal Account registration. `prod-pdf-ceiling` is refused by its own gate until a new plan is written for the owner's decision about them.

Run from a clean checkout equal to `origin/main`, after the pull request is merged.

1. Acceptance, read-only check, then apply:
   ```powershell
   & "C:\Program Files\Git\bin\bash.exe" scripts/hosted-db/acceptance-preflight.sh pdf-ceiling
   ```
   ```powershell
   & "C:\Program Files\Git\bin\bash.exe" scripts/hosted-db/acceptance-apply.sh --plan pdf-ceiling --sha (git rev-parse origin/main)
   ```
2. With the matching frontend on Acceptance, set the limit to 60 on `/admin/media-limits`, upload a PDF close to 60 MB and open it as a buyer.
3. Production: see above; a new plan is needed first.
