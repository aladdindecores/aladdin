# ADR-0045 — Four account modules replace the shared /b2b module

- Status: Accepted (owner decision, 2026-12-15). **Stages 1 and 2 (Showroom) and stage 3 (Supplier, Manufacturer, Importer) implemented.** Stage 4 (deleting `/b2b`) not started.

## Purpose

The business accounts share one route tree, `/b2b/*`. The owner wants four independent account modules and no `/b2b` application module after the migration.

## Current decision

The target routes are `/showroom/*`, `/supplier/*`, `/manufacturer/*` and `/importer/*`. Each module owns its pages, links, redirects and `revalidatePath` calls. `/b2b/*` is removed once every module has migrated.

## Route map (Showroom, stage 2)

`rfqs`, `quotations`, `orders`, `customers`, `leads`, `follow-ups`, `suppliers`, `technicians`, `jobs`, `organization`, `projects`, `reports`, `activity`, `points` (each with its detail, new and edit pages) now answer on `/showroom/<name>`. The pages are shared files re-exported from `/b2b` until the other modules are built, so no page was duplicated.

A Showroom that reaches the `/b2b` address of one of these (an old link, a redirect after a form) is redirected by the `/b2b` layout to the `/showroom` address (`lib/workspace/showroom-routes.ts`; the middleware passes the requested path to the layout in `x-aladdin-path`). The Showroom navigation, the home KPI links and the Points link use `/showroom/*`.

## Stages

1. This ADR and the route map.
2. Showroom: `/showroom/*` addresses and the redirect (done).
3. Supplier (done as for the Showroom: `/supplier/*` serves every page of `/b2b`, the layout admits only Suppliers, `/b2b` forwards a Supplier to the same `/supplier` address, the navigation and the landing use `/supplier`), then Manufacturer and Importer the same way (`/manufacturer/*`, `/importer/*`, one shared `ModuleLayout`). Each module still shares the page files until the last one has moved.
4. Delete `/b2b` after the last module has moved.

## What is deferred

- `/b2b/catalog`, `offers`, `saved` and `settings` are the same pages as the Showroom suite's own `/showroom/catalog|offers|saved|settings` (owner, 2026-12-15): a Showroom is forwarded to them.
- `buyers`, `institutions` and `material-requests` were deleted outright (owner, 2026-12-15): pages, navigation entries, search hits, quick action, dashboard and report links.
- Links written as `/b2b/...` inside shared pages, components and server actions still work for a Showroom through the redirect (one extra hop); they are rewritten per module in stage 3.
- Supplier, Manufacturer and Importer keep `/b2b/*` until their own stage.
