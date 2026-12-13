# ADR-0044 — Product PDF size ceiling: 60 MiB

- Status: Accepted (owner decision, 2026-12-13). Code, tests and migration `20261213090001`; **not applied to any hosted database.**
- Supersedes in part: [ADR-0035](ADR-0035-showroom-product-pdf.md) (only the ceiling in decision 3).

## Purpose

Let an administrator allow product PDFs larger than 25 MiB.

## Current decision

The ceiling of `media_limits` kind `pdf` (place `marketplace`) is 60 MiB. The default (10 MB), the floor (100 KB) and the limit an administrator has stored do not change.

## Rationale

The owner asked for a ceiling of 60.

## Scope

The database CHECK constraint, `admin_media_limit_set`, `media_limits_get` and `MEDIA_LIMIT_CEILING.pdf`.

## What is deferred

A real 60 MiB upload and download on Cloudflare has not been run; it is to be tried on Acceptance.

## Consequences

A Worker has 128 MB of memory, so a file of this size must be held only once: stored files are read into one buffer, and the retry check of an already written object compares it chunk by chunk.

## Related files

`supabase/migrations/20261213090001_pdf_ceiling_60mib.sql`, `frontend/src/lib/media/limits.ts`, `frontend/src/server/storage/content-validation.mjs`, `frontend/src/server/storage/r2-provider.ts`.
