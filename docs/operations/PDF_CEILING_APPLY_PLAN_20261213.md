# Product PDF ceiling 60 MiB: apply plan - 2026-12-13

Status: **not applied** to Acceptance or Production. Every step that writes needs the owner's own GO.

One migration, `20261213090001` (ADR-0044): two functions replaced and one CHECK constraint re-created; no row is rewritten.
## Acceptance: done (2026-12-13)

`20261213090001` is applied: history 315, ceiling 60 MiB, both functions updated. It was applied outside `acceptance-apply.sh`, so that script's
post-checks did not run. The stored PDF limit is still 10 MiB and a near-60 MB upload has not been tried. Plan `pdf-ceiling` is spent.

## Production: `prod-pdf-ceiling` (312 -> 315) - applied 2026-12-13

Applied with `production-apply.sh` from `c735ec0b`: PASS, history 315, permissions match `20261213100001`, 33 catalog objects changed. The stored PDF limit is
still 10 MiB. The preflight takes only the plan name; the apply takes `--plan --sha --backup-label`.

Three migrations together: `20261213090001` (PDF ceiling), `20261213100001` (personal projects) and `20261213100002`, which **opens Personal Account
registration** (owner decision 2026-12-13). No existing row is rewritten. Recovery: the forward-fixes `pdf-ceiling-restore-previous.sql` and
`personal-open-restore-previous.sql` (the second keeps the projects table once it has rows). The snapshot label is a historical reference, not a
current recovery point.

Run from a clean checkout equal to `origin/main`, in PowerShell with Git Bash:

```powershell
& "C:\Program Files\Git\bin\bash.exe" scripts/hosted-db/production-preflight.sh prod-pdf-ceiling
```

```powershell
& "C:\Program Files\Git\bin\bash.exe" scripts/hosted-db/production-apply.sh --plan prod-pdf-ceiling --sha (git rev-parse origin/main) --backup-label aladdin-production-20261212T143007Z
```

Then upload the frontend of the same commit, check it at 0%, promote by hand, and set the PDF limit to 60 in the admin media-limits screen.
