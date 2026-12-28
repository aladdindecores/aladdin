# ADR-0048 - Hosted database migrations run from GitHub Actions

**Status:** Accepted - 2026-12-27. In force since 2026-12-28 (both database secrets set).

## Decision

- `.github/workflows/database-migrations.yml` applies `supabase/migrations` to the Preview database (Supabase Acceptance) on every push to `main`. Merging is the
  go-ahead for Preview; no separate owner GO.
- Production runs only when the owner starts the workflow and approves the `cloudflare-production` environment, after Preview is verified.
- Production refuses migrations that remove or rewrite data (they keep a manual plan in `scripts/hosted-db`) and requires a Production backup that succeeded in
  the last 26 hours. It takes no backup itself, and no database content is ever uploaded as an artifact.
- `Deploy Production` refuses to release while Production has a pending migration (a warning only, until `PRODUCTION_DB_URL` exists).
- Removing or renaming something ships after the code stopped using it. A mistake is fixed by a new migration.

## Trade-off

The database passwords are stored as GitHub environment secrets. The per-plan catalog diff and pinned forward-fix of the manual path are not run by the workflow.
