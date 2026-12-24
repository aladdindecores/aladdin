# Production plan `prod-one-account-phase2` (341 -> 343)

Status 2026-12-23: **built, not applied.** Production (`kkpkgjrweysgvhvkhzun`) read the same day: 341 / `20261221100001`, no co-owner record or claim, nobody with two businesses. Applying it is the owner's step with an explicit GO.

## What it pushes

| Version | What |
|---|---|
| `20261223090001` | one business per account (database guard) |
| `20261224090001` | a manager can cancel an invitation; the verified co-owner functions are dropped |

The released frontend keeps working between the push and the promote: it hides the co-owner section when `my_co_owner_state` fails. Its "add business" entry is refused by the database until the new frontend is promoted.

## Before you run it

Accounts that have both a personal persona and a business (4 on Production on 2026-12-22) lose the personal `/home` pages for settings, points, network, own job applications and assigned work, and the professional profile editor, once the new frontend is live.

## Run (owner)

```
bash scripts/hosted-db/production-preflight.sh prod-one-account-phase2        # read-only
bash scripts/hosted-db/production-apply.sh --plan prod-one-account-phase2 --sha <origin/main sha> --backup-label aladdin-production-20261222T095352Z
```

The label is a pinned, restore-tested reference snapshot; this plan does not need a new one. Then upload the frontend of the same commit (workflow `cloudflare-production.yml`, phase `frontend-upload`), check it at 0% and promote by hand.

## Recovery

One forward-fix, applied as a new migration with the owner's approval: `scripts/hosted-db/forward-fix/one-account-phase2-restore-previous.sql`. CI proves it restores the pre-release catalog exactly. No row is lost.
