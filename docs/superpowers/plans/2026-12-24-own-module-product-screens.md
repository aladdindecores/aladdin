# Own-module product screens Implementation Plan

**Goal:** a supplier, manufacturer, importer, engineer or contractor account never gets a `/showroom` link; a Showroom keeps every address.

**Status:** address table and approach approved by the owner on 2026-12-24. Built on #517; nothing is merged without the owner's approval.

**Architecture:** "My products" and "My offers" move from `app/(workspace)/showroom/` into `app/(workspace)/[module]/`, which also serves `/showroom/...` for them (a move, so no page is duplicated: the Worker memory limit). `requireShowroomContext` admits `showroom_dealer` only and sends any other type to the same page of its module.

## Global constraints

- Product owners: `showroom_dealer`, `supplier`, `manufacturer`, `importer`, `engineer`. A contractor gets no product or offer entry (sidebar, home, search).
- "My offers" joins the sidebar of the four non-showroom product owners. Network and Marketplace stay Showroom only.
- No re-exported tree per account type. No merge.

## Tasks

1. **Tests first.** `showroom-routes.test.ts`: `moduleEquivalentOf(path, orgType)` per account type. A nav test per account type: no `href` starts with `/showroom` (sidebar, search, home).
2. **Routes.** Move `my-products/*`, `my-offers/*` and `marketplace/pdf/[fileId]` to `[module]`; `[module]/layout` accepts `showroom`; delete `showroom/[page]` and keep its old-link redirects in `next.config.ts`.
3. **Guard.** `requireShowroomContext` (dealer only) and `requireProductOwnerContext`; middleware passes `x-aladdin-path`; `home/layout.tsx` frames dealers only.
4. **Links and actions.** `workspace-nav`, `global-search`, `quick-actions`, `supply-dashboard`, `_shared/rfqs`, `_shared/settings`, offer and product views, `product-form`, `own-products` / `offers` / `saved-products` actions and `revalidatePath`.
5. **Proof.** lint, typecheck, tests, `next build` and the route manifest for `/showroom/my-products`; then the PR (stacked on #517).

## Review focus

- A contractor opening `/contractor/my-products` or `/showroom/my-products`: sent to `/contractor`.
- A query string on an old link survives the redirect.
- A server action called by a non-showroom account still loads its next batch.
- A forged `x-aladdin-path` header from a client is overwritten by the middleware.
- `/showroom/sign-in` still answers 404.
