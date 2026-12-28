# Central Payment, Stage 2: Delivery Prices Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The admin sets one delivery price list (zone × size × speed). A showroom uses Aladdin's courier at that price, or, once allowed, delivers itself at its own price, which is compared with the list.

**Architecture:** The price list is one versioned document, like the payment settings. A new function answers "what does delivery cost here" in exactly the JSON shape the buyer screens already read, so those screens keep their code. Everything is behind a switch that is off by default; with it off, every existing answer is unchanged.

**Tech Stack:** Supabase SQL + pgTAP, Next.js App Router, React, TypeScript strict, zod, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-24-central-payment-design.md` ("سعر التوصيل" and "قرارات المرحلة 2")

**Visual reference:** `docs/product/drafts/delivery-mockup.html` (on the owner's machine, not committed)

## Global Constraints

- Read root `AGENTS.md`, `supabase/AGENTS.md`, `frontend/AGENTS.md`, `docs/AGENTS.md` and `docs/frontend/UI_CONTRACT.md` first.
- Worktree `D:/marketplace-wt-cleanup`, branch `docs/central-payment-stage-2`. Do not touch `d:\marketplace`.
- Run frontend tools from `frontend/` with `npx --yes pnpm@9.0.0 ...` (`npx vitest` alone does not work here).
- No local Docker: pgTAP runs only in the CI job `supabase-rls`. Never claim a database test passed before CI shows it.
- This plan applies a migration to no hosted database and turns the switch on nowhere. Each is a separate step with the owner's word.
- **With the switch off, checkout, cart, catalog, product and seller answers are identical to today.** No existing test file is edited to make it pass, except additions.
- `fee_egp` and `next_day_fee_egp` in `marketplace_delivery_rates` are never changed or deleted by this work.
- Existing SQL functions change only through guarded text patches that raise unless the expected text is found exactly once.
- No new runtime dependency. Money is `numeric`, never a float, in the database. All prices are computed in the database; the browser only shows them (the admin "try a price" box is the one exception, marked as a preview).
- Every text exists in Arabic and English. In Arabic avoid words ending in "لًا" (the site font misplaces the tanwin).
- No raw hex, logical CSS properties only, light and dark, RTL and LTR, no horizontal overflow at 320 px.

## Rules this plan fixes

- **Zone of a place:** an exception for the exact place, else the zone of its governorate. An exception is one of: another zone, its own prices, or "not delivered".
- **Zones at the start:** z1 cairo, giza. z2 alexandria, beheira, dakahlia, damietta, gharbia, ismailia, kafr-el-sheikh, monufia, port-said, qalyubia, sharqia, suez. z3 the other thirteen. Exception: `qalyubia/obour` follows z1.
- **Example prices** `[normal, fast]`: z1 light 60/110, medium 200/300, heavy 600/900. z2 90/160, 450/700, 1200/1800. z3 120/220, 900/1400, 2200/3200. Days from-to: z1 1-2, z2 2-4, z3 3-6.
- **Type size and raising quantity** (0 = never): wallpaper light 50, poster light 0, corner_trim light 60, curtain light 20, cornice medium 60, skirting medium 60, wall_panel medium 40, wood_alternative medium 40, marble_alternative medium 20, sheeboard medium 20, interior_door medium 6, armored_door heavy 0, vinyl_flooring medium 20, spc_flooring medium 20, hdf_flooring medium 20, paint medium 15.
- **Size of an order:** add the quantities of each type; a type whose total reaches its number goes up one step (heavy stays heavy); the order takes the largest. One fee per order.
- **Dates:** normal = today + preparation days + zone days. Fast = today + preparation days + 1. (Today's next-day promise ignores preparation; it stays so only while the switch is off.)
- **Fast** is offered by whoever the setting `fast_by` allows: `aladdin` (start) or `all`. With `all`, a self-delivering showroom may also write a fast price per zone and size; empty means it does not offer fast there. That price is compared with the fast reference price under the same limits and must not be below its normal price. Turning the setting back keeps the prices but stops offering them. `next_day.fee_egp` is the **extra** over normal, as the buyer screens already expect: fast price − normal price.
- **Two kinds of free delivery; whoever makes the offer pays.** Each showroom's part of the cart is its own order with its own delivery, so every condition is tested on that order's products alone, never on the whole cart.
  - *Showroom offer:* the free minimum, free products and free places that exist today. With Aladdin's courier it needs `seller_offers` = true (start), and the order records the normal price as owed by the showroom (deducted in stage 5). A self-delivering showroom always may, at its own cost.
  - *Aladdin offer (new):* `platform_offer` with on (start: off), minimum, zones and last day (Cairo date, inclusive). Only for orders carried by Aladdin's courier. Aladdin bears the normal price.
  - *Superseded 2026-12-28 (see ADR-0046): there is no `both_pay`; the showroom's offer comes first and Aladdin's pools the rest, up to `platform_offer.max_showrooms`.*
  - *Both apply (old rule):* `both_pay` = `seller` (start) or `aladdin`. The buyer never sees who pays, only "offer from the showroom" or "offer from Aladdin".
  - An offer makes only normal delivery free. For fast the buyer pays the extra.
- **Self-delivery:** allowed by the existing payment setting `self_delivery` (`none`, `approved`, `all`). The showroom writes one normal price per zone and size (and a fast one when `fast_by` is `all`); its places, days and type exceptions stay as they are. A place it does not cover is not delivered. A missing price means not delivered for that zone and size.
- **Comparison** uses exact numbers, `price * 100 > reference * (100 + percent)`: up to 20% works; above 20% and up to 50% works and is listed; above 50% is stored as pending and the previous price keeps working. With no previous price, delivery there is unavailable until approval. The reference is the zone price, never a place exception.
- **A change in the reference list never stops a working price** and never approves a pending one. Only the comparison shown changes.
- **Orders keep what they were placed with:** mode, list version, zone, size, normal price, who bears it (`buyer`, `seller`, `aladdin`) and which offer applied.

## Review Focus

1. The cart shows one fee and checkout charges another, because the quantity raises the size (Task 4 test: 39 panels 200, 40 panels 600, cart and quote equal).
2. The price list changes between the quote and the confirm button: the order is refused with the existing "quote changed" answer, never placed at a price the buyer did not see (Task 4).
3. A showroom with a pending price edits it down to an allowed one: the pending value disappears and the new price works at once (Task 3).
4. An admin approves a price at the moment the showroom changes it: the approval is refused as stale (Task 3).
5. A cart from two showrooms: one is free and the other is not, and each checkout charges what the cart showed (Task 4, Task 8).
6. A showroom loses the self-delivery permission while it is active: new orders use Aladdin's courier, its prices are kept, and it is told (Task 3).

---

### Task 1: Spec, decision and state records

**Files:**
- Modify: `docs/superpowers/specs/2026-12-24-central-payment-design.md` (section "قرارات المرحلة 2", committed with this plan), `docs/decisions/ADR-0046-central-marketplace-payments.md`, `docs/marketplace/MARKETPLACE.md`, `docs/operations/RUNTIME_STATE.md`, `docs/operations/AGENT_WORK_LOG.md`

- [ ] **Step 1: Add the delivery rules above to ADR-0046 and `MARKETPLACE.md`**, naming the switch and that per-place fees stop being used when it is on.
- [ ] **Step 2: Record stage 1's real state:** #531 merged as `9b56146d` (2026-12-26); migration `20261225090001` applied to Acceptance (history 343 to 344), not to Production; settings versions 2 and 3 on Acceptance are test rows with the starting values restored.
- [ ] **Step 3: Read ADR-0047** and describe the preview deployment exactly as it says (merging to `main` deploys the preview).
- [ ] **Step 4: Commit** `docs: delivery price rules and stage 1 state`

---

### Task 2: The price list

**Files:**
- Create: `supabase/migrations/20261228100001_marketplace_delivery_price_list.sql`, `supabase/tests/498_marketplace_delivery_price_list_test.sql`
- Modify: `supabase/tests/85_*` (exclude the three new permission keys, as stage 1 did; the count stays 25)

**Interfaces, produces:**
- `public.marketplace_platform_settings.central_payment_enabled boolean not null default false`; `app.marketplace_central_payment_on() returns boolean`
- Table `public.marketplace_delivery_price_versions (version integer pk, settings jsonb, reason text, created_by uuid, created_at)`, append-only, no client grants, seeded with version 1
- `app.marketplace_delivery_prices_check(jsonb) returns void`, `app.marketplace_delivery_prices_current()` returns the newest row
- `app.marketplace_delivery_zone(p jsonb, p_gov text, p_area text) returns jsonb`: `{zone, on, own, days:[a,b], light:[n,f], medium:[n,f], heavy:[n,f]}`, or null when not delivered
- `app.marketplace_delivery_size(p jsonb, p_items jsonb) returns text`, items `[{"type":"wall_panel","qty":12}]`
- `public.admin_marketplace_delivery_prices() returns jsonb` (`version`, `settings`, `history`) and `public.admin_marketplace_delivery_prices_save(p_settings jsonb, p_expected_version integer, p_reason text) returns integer`
- Permissions `marketplace_delivery.view` and `marketplace_delivery.review` (Administrator, Super Admin), `marketplace_delivery.manage` (Super Admin)

Document shape:

```json
{"zones": {"z1": {"on": true, "days": [1, 2], "light": [60, 110], "medium": [200, 300], "heavy": [600, 900]}, "z2": {}, "z3": {}},
 "governorates": {"cairo": "z1"},
 "places": {"qalyubia/obour": {"zone": "z1"}, "matrouh/siwa": {"off": true}, "cairo/x": {"own": {"days": [1, 3], "light": [70, 120], "medium": [], "heavy": []}}},
 "types": {"wallpaper": {"size": "light", "raise_at": 50}},
 "fast_enabled": true, "fast_by": "aladdin", "seller_offers": true, "platform_offer": {"on": false, "min_egp": 3000, "zones": ["z1"], "last_day": "2027-01-31"}, "both_pay": "seller", "allow_percent": 20, "approve_percent": 50}
```

(The empty objects and lists above only shorten the example; the check refuses them.) The start data includes only the Obour exception; Siwa is the mockup's example.

- [ ] **Step 1: Write test 498 first.** Assertions:
  - the switch is false after migration, and no client role can read or write the versions table
  - the seed passes the check, has all 27 governorates and all 16 types
  - `platform_offer` starts off; when on, a missing minimum, last day or zone is refused
  - `fast_by` starts as `aladdin`; any value other than `aladdin` or `all` is refused
  - refused by name: a missing governorate, an unknown place, an unknown type, a price below 0 or with decimals, prices above 20000, fast below normal while fast is on, days from after to, `approve_percent` below `allow_percent`, an extra key
  - zone: cairo/new-cairo z1; qalyubia z2; qalyubia/obour z1; assiut/assiut z3; a place with `off` and a zone with `on: false` give null; an `own` place gives its own prices
  - size: 39 wall_panel medium, 40 heavy; 49 wallpaper light, 50 medium; 1000 poster light; 1 armored_door heavy; two lines of 25 wallpaper together medium; wallpaper with interior_door medium
  - save: Administrator refused, Super Admin accepted; no reason, no change and a stale version refused; history names the actor, reason and each changed leaf (`zones.z1.medium.0` from 200 to 350)
- [ ] **Step 2: Run the local trial** (`pgtry/run.mjs` in the session scratchpad). Expected: fails because the functions do not exist.
- [ ] **Step 3: Write the migration.** Copy the structure of `20261225090001` (append-only trigger, advisory lock, `app.site_content_reason`, stale check). History compares leaves, so it needs a recursive flatten of the document into `path, value`; places are compared per place, not per leaf.
- [ ] **Step 4: Run the local trial again.** Expected: the migration loads and the checks pass there. CI remains the proof.
- [ ] **Step 5: Commit** `feat: versioned marketplace delivery price list`

---

### Task 3: Showroom mode, prices and approval

**Files:**
- Create: `supabase/migrations/20261228100002_marketplace_showroom_delivery.sql`, `supabase/tests/499_marketplace_showroom_delivery_test.sql`

**Interfaces:**
- Consumes Task 2's functions and the payment setting `self_delivery`.
- Produces:
  - `public.marketplace_seller_delivery_modes (seller_organization_id pk, mode text default 'aladdin' check in ('aladdin','self'), request text check in ('none','asked','approved','refused'), requested_at, reviewed_by, reviewed_at, review_note)`
  - `public.marketplace_seller_zone_prices (seller_organization_id, zone, size, speed text check in ('normal','fast'), live_egp, pending_egp, approved_egp, change_requested boolean, request_note, revision integer, updated_at, pk (seller, zone, size, speed))`
  - `app.marketplace_self_delivery_allowed(p_org uuid) returns boolean`, `app.marketplace_delivery_mode(p_org uuid) returns text` (the effective mode: `self` only when chosen **and** allowed)
  - `app.marketplace_price_grade(p_price numeric, p_reference numeric, p_allow integer, p_approve integer) returns text` (`fine`, `high`, `held`)
  - Seller: `marketplace_seller_delivery_plan_get(uuid)`, `marketplace_seller_self_delivery_request(uuid)`, `marketplace_seller_delivery_mode_save(uuid, text)`, `marketplace_seller_zone_prices_save(uuid, jsonb)` with `[{zone, size, speed, price_egp}]`
  - Admin: `admin_marketplace_showroom_delivery()` (requests, and prices each with reference, percent and status), `admin_marketplace_self_delivery_review(uuid, boolean, text)`, `admin_marketplace_zone_price_review(p_org uuid, p_zone text, p_size text, p_speed text, p_revision integer, p_action text, p_note text)` with action `approve` or `ask_change`

- [ ] **Step 1: Write test 499 first.** Assertions:
  - grade against 60: 72 fine, 73 high, 90 high, 91 held; against 200: 300 high, 301 held; against 0: 0 fine, 1 held
  - a held price goes to pending while `live_egp` stays; with no live price it stays null; then an allowed price clears pending and any request to change
  - approve moves pending to live and records `approved_egp`, so saving the same price again is not held; an old revision is refused as stale; `ask_change` needs a note
  - removing a price (null) works; only zones the showroom's places reach are accepted
  - a fast price is refused while `fast_by` is `aladdin`; with `all`, z1 light fast 120 and 165 work against 110, 166 is held, and a fast price below the normal price is refused
  - a new reference version changes neither live nor pending rows
  - mode `self` refused before approval; accepted after; with `self_delivery` = `all` no request needed; with `none`, or after a refusal, the effective mode returns to `aladdin` and prices remain
  - another showroom's member and a member without the delivery capability are refused; Administrator can review; a user without admin permission cannot; all writes are in the settings events with the actor
  - the showroom is notified (`app.notify_from_template`) on approval, refusal, price approval and request to change
- [ ] **Step 2: Trial, expected to fail.**
- [ ] **Step 3: Write the migration.** Reuse the seller write check of `marketplace_seller_delivery_terms_save` and extend the `kind` check of `marketplace_seller_settings_events`. RLS on, no client grants on either table.
- [ ] **Step 4: Trial, expected to pass. Commit** `feat: showroom delivery mode and reviewed zone prices`

---

### Task 4: Use the prices in cart, catalog and checkout

**Files:**
- Create: `supabase/migrations/20261228100003_marketplace_central_delivery_terms.sql`, `supabase/tests/500_marketplace_central_delivery_terms_test.sql`

**Interfaces, produces:**
- `app.marketplace_delivery_terms_v2(p_seller uuid, p_gov text, p_area text, p_items jsonb) returns jsonb`: the exact keys of `app.marketplace_delivery_terms`, plus `delivered_by`. A separate internal function `app.marketplace_delivery_basis(...)` returns `version, zone, size, normal_egp, borne_by, offer`; it is never sent to a browser.
- `public.marketplace_orders.delivery_basis jsonb` (null for orders placed with the switch off)

- [ ] **Step 1: Capture today's answers.** Test 500 starts with the switch off and asserts that terms, `marketplace_public_delivery`, `marketplace_public_cart` and the quote equal the values computed from the rates table, for a priced place, an uncovered place, no place, free over a minimum and next day.
- [ ] **Step 2: Add the switch-on assertions** (switch set inside the test transaction):
  - courier mode: 12 wall_panel to new-cairo 200, fast extra 100; 40 give 600 and extra 300; obour 200; qalyubia 450; an `off` place is `not_available`
  - dates with preparation 2 on day D: normal D+3 to D+4 in z1, fast D+3
  - no place chosen: status `needs_area`, `fee_min_egp` 60 and `fee_max_egp` 2200 for the whole list
  - showroom offer, minimum 5000: products 10200 give fee 0 (100 for fast), borne by `seller`; with `seller_offers` false the buyer pays 200; a product marked free behaves the same
  - Aladdin offer, minimum 3000 in z1: products 3200 give fee 0 borne by `aladdin`; 2560 pays 200; Alexandria pays; the last day counts and the next day does not; a self-delivering showroom's order never gets it
  - both apply: borne by `both_pay`
  - a cart of two showrooms: 10200 at one (own offer) and 2560 at the other gives 0 and 200, although the cart is above 3000
  - self mode: live price used, pending ignored, uncovered place and missing price `not_available`, type exceptions respected, showroom's own days used; fast absent with `fast_by` = `aladdin`; with `all`, normal 60 and fast 120 give extra 60, and an empty or pending-only fast price gives no fast
  - cart with quantities 39 and 40 equals the quote; a cart line without quantity counts as 1
  - price list saved after the quote: placing is refused with the existing changed-quote error and no order is written
  - the placed order keeps its fee and `delivery_basis` after a later list change
  - publication check: in courier mode only preparation days are required; in self mode at least one covered place with days and one live price
  - no public answer contains the version, basis, organization id, reference or pending price
- [ ] **Step 3: Write the migration.** `marketplace_delivery_terms` and `_for_type` get one early branch to v2 when the switch is on, with one item of quantity 1 (the catalog and product page show the price of one piece). Patch the quote to pass all lines; patch the cart to read optional `qty` (1 to 9999) and take its fee from v2 when on; patch the publication check and the order insert. Find each function's newest body first: the catalog was last replaced in `20261212100001`, the quote patched in `20261221090002` and `20261209110001`.
- [ ] **Step 4: Trial, then commit** `feat: central delivery terms behind the payment switch`

---

### Task 5: Admin model and actions

**Files:**
- Create: `frontend/src/lib/marketplace/delivery-prices.ts` (+ `.test.ts`), `frontend/src/server/actions/marketplace-delivery-prices.ts` (+ `.test.ts`)
- Modify: `frontend/src/lib/permissions/admin.ts`, `frontend/src/types/database.types.ts` (only the new functions, table and columns)

**Interfaces, produces:** `deliveryPricesSchema` (zod) and type `DeliveryPrices`; `sizeFor(p, type, qty)`; `priceFor(p, governorate, area, type, qty): {zone, own, size, raised, normal, fast, days} | null`; `gradePrice(price, reference, p)`; `changedPaths(a, b)`; server actions `saveDeliveryPrices`, `reviewSelfDelivery`, `reviewZonePrice`, each returning the same result shape as `marketplace-payment-settings.ts`.

- [ ] **Step 1: Write failing tests** with the same numbers as tests 498 and 499 (39/40 panels, 49/50 wallpaper, obour, an off place, 72/73/90/91 against 60, 300/301 against 200), Arabic digits `٣٥٠` read as 350, and empty, `-1`, `12.5` refused on the named field.
- [ ] **Step 2: Implement, run** `npx --yes pnpm@9.0.0 exec vitest run src/lib/marketplace src/server/actions/marketplace-delivery-prices.test.ts`. Expected: PASS.
- [ ] **Step 3: Commit** `feat: delivery price model and admin actions`

---

### Task 6: Admin pages

**Files:**
- Create: `frontend/src/app/admin/marketplace/delivery/page.tsx`, `.../delivery/showrooms/page.tsx`; in `frontend/src/features/admin/marketplace/`: `delivery-prices.tsx`, `delivery-places.tsx`, `delivery-sizes.tsx`, `delivery-free.tsx`, `delivery-try.tsx`, `showroom-delivery.tsx`, each with a test
- Modify: `components/admin/admin-nav.tsx`, `lib/i18n/messages/*`; share the reason and history parts of `payment-settings-history.tsx` instead of copying them

Layout and wording follow the mockup. `/admin/marketplace/delivery` has the sections Prices, Zones, Product sizes and Free delivery, saved together as one version. `/admin/marketplace/delivery/showrooms` has the requests and the comparison.

- [ ] **Step 1: Write failing tests:** save disabled without a change or a reason; fast below normal shows a message on that field; a zone switched off keeps its numbers when switched on again; moving a governorate, adding and deleting a place; the try box uses unsaved numbers and says why; a stale save keeps the typed values and offers a reload; Administrator sees the list read-only but can review showroom prices; filters by status, zone and showroom; "contact" opens the showroom's verified phone or email, and is absent when there is none.
- [ ] **Step 2: Implement and run the tests.** While the switch is off, both pages say that these prices are not used on the site yet.
- [ ] **Step 3: Look at it** in a temporary uncommitted route at 320, 768 and 1440 px, Arabic and English, light and dark; `scrollWidth` never exceeds the window. Delete the route.
- [ ] **Step 4: Commit** `feat: admin delivery prices and showroom comparison pages`

---

### Task 7: Showroom delivery page

**Files:**
- Modify: `frontend/src/app/(workspace)/showroom/marketplace/delivery/page.tsx`, `features/marketplace/seller/delivery-editor.tsx`, `delivery-model.ts`, `areas-editor.tsx`, `errors.ts`, `server/actions/marketplace-seller.ts`, `server/queries/marketplace-seller.ts`
- Create: `features/marketplace/seller/delivery-plan.tsx` (+ test)

- [ ] **Step 1: Write failing tests:** switch off gives today's page unchanged; courier mode shows preparation days, starting price, the showroom's own offer only when `seller_offers` allows it, saying it pays, and pickup; asking for approval, then waiting, then refused with its note; self mode shows only zones its places reach, with "usual 200", "27% above usual", "waiting for approval, 450 works now" and "Aladdin asks you to lower it"; the fast price grid appears only when `fast_by` is `all`; the per-place price field is hidden when the switch is on.
- [ ] **Step 2: Implement, run the seller tests, look at it at the three widths, commit** `feat: showroom chooses who delivers and sets zone prices`

---

### Task 8: Buyer side

**Files:**
- Modify: `server/actions/marketplace-cart.ts`, `features/marketplace/live/public-contract.ts`, `live-delivery-copy.ts`, `checkout/checkout-copy.ts`

- [ ] **Step 1: Write failing tests:** the cart sends `qty`; changing it asks for a new quote and a slower older answer never replaces a newer one; the fast option reads "توصيل سريع" with its date, not "next day", when `delivered_by` is present; the old wording stays when it is absent; free delivery with fast shows only the extra; each showroom's part shows its own fee and "offer from the showroom" or "offer from Aladdin"; the "free delivery" filter also finds products that Aladdin's offer makes free for one piece.
- [ ] **Step 2: Implement, run the marketplace tests, commit** `feat: quantity-aware delivery price in cart and checkout`

---

### Task 9: Contracts, whole check and records

**Files:** `supabase/permissions/20261228100001.json`, `...90002.json`, `...90003.json`, `docs/architecture/ARCHITECTURE_GUIDE.md`, `RUNTIME_STATE.md`, `AGENT_WORK_LOG.md`

- [ ] **Step 1: Permission contracts:** full snapshots; only the new functions are added. Run `node --test scripts/migration-policy.test.mjs`. Expected: PASS.
- [ ] **Step 2: Run typecheck, lint and the full Vitest suite** in parallel parts. Expected: zero errors.
- [ ] **Step 3: Review the whole branch** against the Review Focus; each fix starts with a failing test.
- [ ] **Step 4: Records and commit.** Say plainly that database tests are not proven until CI runs them.
- [ ] **Step 5: Ask the owner before pushing.** Then PR and CI (`supabase-rls` runs 498, 499 and 500 on a clean database, twice). Merging deploys the preview. Applying to Acceptance and turning the switch on there are two more questions.

**Done when:** CI is green and, on Acceptance with the switch on, the owner changes a price in the admin and sees it in checkout; a showroom price above 50% waits and works after approval. The switch is then turned off again until stage 3, because checkout still pays the showroom until then.

## Not in this stage

Payment to Aladdin (3), courier assignment and delivery code (4), deducting free delivery from the showroom (5), return shipping (6), real prices (the owner enters them in the admin).
