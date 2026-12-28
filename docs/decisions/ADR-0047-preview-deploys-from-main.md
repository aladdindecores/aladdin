# ADR-0047 — The Acceptance preview deploys from `main`; one Production deploy workflow

**Status:** Accepted · 2026-12-26 · owner request

**Amends:** decision 2 (Deploys) of [ADR-0024](ADR-0024-vercel-retired.md). Everything else there stands.

## Purpose

Say where each deploy lives and what starts it.

## Current decision

- **Production** deploys only through the manual `Deploy Production` workflow (`.github/workflows/cloudflare-production.yml`), from `main`, behind the owner's approval. It covers the app stages and the video Workers. Since 2026-12-27 (owner request) the release stage is `frontend-upload`: in one run it deploys the backend, uploads the frontend version, verifies it and promotes it to 100%; the separate `frontend` stage is removed. There is no 0% testing step before users get the version; rollback is `wrangler rollback --env production`. Migrations are still applied separately, first.
- **Acceptance** deploys are jobs of `CI` (`.github/workflows/ci.yml`). The preview frontend deploys on every push to `main` once the checks pass. The backend, media and transcode previews and the hosted E2E run only when their suite is picked by hand.

## Rationale

The owner wants a single deploy workflow in the Actions list and a preview that follows the merged code without a manual step.

## Scope

GitHub Actions only. No hosting, database or Production change.

## What is deferred

Showing unmerged local edits on the preview.

## Consequences

- A migration must be applied to Acceptance **before** code that needs it is merged: the preview deploys without asking.
- A failed preview deploy turns the `CI` run on `main` red.
- Runs of `CI` on `main` are no longer cancelled by a newer push, so a deploy is never cut off half way.

## Related files

[`cloudflare-frontend.md`](../guides/cloudflare-frontend.md)

**Amendment 2026-12-27:** `Deploy Production` takes no inputs; one run is the release. The video stages are in `cloudflare-video-production.yml`.

**Amendment 2026-12-28 (owner request: fewer checks):** `CI` keeps the checks every pull request runs and the preview frontend deploy. Suites that depend on changed files are in `area-checks.yml`; everything run by hand, including the preview backend, media and transcode deploys and the hosted E2E, is in `on-demand.yml`.
