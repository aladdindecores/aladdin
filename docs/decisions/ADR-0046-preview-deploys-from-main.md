# ADR-0046 — The Acceptance preview deploys from `main`; one Production deploy workflow

**Status:** Accepted · 2026-12-26 · owner request

**Amends:** decision 2 (Deploys) of [ADR-0024](ADR-0024-vercel-retired.md). Everything else there stands.

## Purpose

Say where each deploy lives and what starts it.

## Current decision

- **Production** deploys only through the manual `Deploy Production` workflow (`.github/workflows/cloudflare-production.yml`), from `main`, behind the owner's approval. It covers the app stages and the video Workers.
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
