# ADR-0045 — Four account modules replace the shared /b2b module

- Status: Accepted (owner decision, 2026-12-15). **All four stages implemented in code**; `/b2b` is no longer a module. Not applied to any hosted environment.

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
4. Retire `/b2b` (done): the page files moved to the private folder `app/(workspace)/_shared/` (not routable) and every module tree re-exports them; `/engineer/*` (organization type `design_office`) and `/contractor/*` (`contractor_company`) joined the other modules, so six trees exist: `/showroom`, `/supplier`, `/manufacturer`, `/importer`, `/engineer`, `/contractor`. `app/(workspace)/b2b/[[...path]]/route.ts` is the only thing left under `/b2b`: it redirects an old link, a bookmark or a `redirect("/b2b/...")` to the same page of the caller's module, answers 404 where the module has no such page and sends a caller without a business to `/home`. It renders nothing and can be deleted once the `/b2b` literals (about a thousand, in pages, components and server actions) have been rewritten.

## What is deferred

- `/b2b/catalog`, `offers`, `saved` and `settings` are the same pages as the Showroom suite's own `/showroom/catalog|offers|saved|settings` (owner, 2026-12-15): a Showroom is forwarded to them.
- `buyers`, `institutions` and `material-requests` were deleted outright (owner, 2026-12-15): pages, navigation entries, search hits, quick action, dashboard and report links.
- Links written as `/b2b/...` inside shared pages, components and server actions still work for a Showroom through the redirect (one extra hop); they are rewritten per module in stage 3.
- Supplier, Manufacturer and Importer keep `/b2b/*` until their own stage.

## Deferred: organization type names

The owner wants the Engineer account linked to an organization type `engineer` and the Contractor account to `contractor`, instead of `design_office` and `contractor_company`. That is a database change (the `organization_type` enum, every function and policy that names the old values, the permission contracts, pgTAP tests and hosted environments) and is not part of this ADR's code change. The module prefixes are derived from one map (`OWN_MODULES` in `lib/workspace/showroom-routes.ts`), so the rename later changes that map and nothing else in the routing.

## Update 2026-12-15: the `/b2b` address is gone

The forwarding handler `/b2b/[[...path]]` was deleted (owner decision). Nothing in the code builds a `/b2b` address any more: links, redirects and cache paths come from `moduleBase()` / `useNavBase()` (or a `base` prop), navigation templates are written `{module}/rfqs`, `sanitizeNext` falls back to `/home` (`DEFAULT_NEXT`), and the profile checklist's organization steps open `{moduleRoot}/settings`. An old `/b2b/...` link, e-mail or bookmark now answers 404. A caller with no business gets `/home` from `moduleBase()`.

## Update 2026-12-15: organization types renamed (prepared, not applied)

Migration `20261216090001_org_type_engineer_contractor.sql` renames `design_office` -> `engineer` and `contractor_company` -> `contractor`. The code, seeds, pgTAP tests and the `OWN_MODULES` map already use the new names, so this change must reach a database only together with that migration (plan: `docs/operations/ORG_TYPE_ENGINEER_CONTRACTOR_PLAN_20261215.md`). Nothing has been applied to Acceptance or Production.

## Update 2026-12-23: one route tree for five modules

The addresses and the ownership rules above are unchanged. The five identical trees (`supplier`, `manufacturer`, `importer`, `engineer`, `contractor`) are now one, `app/(workspace)/[module]/`; its layout admits only those five segments (`orgTypeOfModule`) and answers 404 for any other. `/showroom` keeps its own tree.

Why: every page file is a route with its own client reference manifest, and OpenNext inlines all of them into the Worker. Six trees took the app from 217 to 416 pages and the Production Worker from about 117 MB to 150-160 MB of memory, above the 128 MB limit; median requests then paid a fresh start (about 700 ms CPU). **Do not add a re-export tree per account type again.**

A module that needs its own page adds a static folder for it (`app/(workspace)/supplier/<page>/page.tsx`) with a `supplier/layout.tsx` that renders `ModuleLayout`; Next prefers the static page and keeps serving the rest from `[module]`.

## Update 2026-12-24: `/showroom` belongs to the Showroom only

Owner decision. Supplier, manufacturer, importer and engineering-office accounts no longer use `/showroom/...` for their products and offers: `my-products`, `my-offers` and the gallery PDF route live in `app/(workspace)/[module]/`, which also serves them for `/showroom` (moved, not copied, for the Worker memory limit). `requireShowroomContext` admits `showroom_dealer` only and sends any other account type to the same page of its own module (`moduleEquivalentOf`; the middleware passes the requested address as `x-aladdin-path`). A contractor owns no products and is offered no product or offer entry. The `/showroom/[page]` placeholder is gone; its old-link redirects are in `next.config.ts`, and the hidden `purchase-requests` placeholder now answers 404.
