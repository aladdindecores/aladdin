# Central Payment, Stage 1: Settings and Ledger Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An admin page where the owner changes the marketplace payment rules (versioned, with a reason), and an append-only double-entry ledger that later stages write to.

**Architecture:** One migration adds a table of immutable numbered settings versions and two ledger tables. All access is through `SECURITY DEFINER` functions, the same way as `20261220100001_subscription_plans.sql`. The page at `/admin/marketplace/payments` edits one settings document and saves it as the next version.

**Tech Stack:** Supabase SQL + pgTAP, Next.js App Router, React, TypeScript strict, zod, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-24-central-payment-design.md`

## Global Constraints

- Read root `AGENTS.md`, `supabase/AGENTS.md`, `frontend/AGENTS.md`, `docs/AGENTS.md` and `docs/frontend/UI_CONTRACT.md` first.
- Worktree `D:/marketplace-wt-cleanup`, branch `docs/central-payment-design`, updated to `origin/main`. Do not touch `d:\marketplace`.
- Run frontend tools from `frontend/` with `npx --yes pnpm@9.0.0 ...` (`npx vitest` alone does not work here).
- No local Docker: pgTAP runs only in the CI job `supabase-rls`. Never claim a database test passed before CI shows it.
- This plan applies the migration to no hosted database.
- **Nothing in checkout, orders or seller pages changes in this stage.** The page says so.
- No new runtime dependency.
- A refund for a defective, damaged or late order is always full. There is **no** setting for it, and the page says it is fixed.
- Money is `numeric(14,2)`, never a float, in the database.
- Every text exists in Arabic and English. In Arabic avoid words ending in "لًا" (the site font misplaces the tanwin): write "بالكامل", not "كاملًا".
- No raw hex, logical CSS properties only, light and dark, RTL and LTR, no horizontal overflow at 320 px.

## Decisions made in this plan

- **Commission accepts two decimals** (for example 7.5). Every other number is whole.
- **Two permissions now**, `marketplace_payments.view` (Administrator, Super Admin) and `marketplace_payments.manage` (Super Admin). The other four areas in the spec (receipts, couriers and cash, payouts and refunds, delivery prices) get theirs in the stage that builds them.
- **Not in this document yet:** price tolerance (20% / 50%) and fast delivery go with the delivery prices in stage 2; Aladdin's InstaPay address and the order's terms snapshot go with checkout in stage 3.
- **The example on the page is an illustration** computed in the browser. Real amounts are computed in the database in later stages.

## Review Focus

1. Two admins save at the same time: the second is refused as stale and nothing is lost (Task 2, Task 5).
2. The same payment event is posted twice, after a retry or a double click: one transaction exists, and the second call returns it (Task 3).
3. The same key arrives with a different amount: refused, never silently accepted as the first (Task 3).
4. Numbers typed as `٧٫٥`, empty, `-1`, `1.234` or `51`: Arabic digits are read, the others are refused with a message on the field (Task 4, Task 5).
5. The deposit is switched off and on again: its percentage is kept (Task 5).

---

### Task 1: Decision record

**Files:**
- Create: `docs/decisions/ADR-0046-central-marketplace-payments.md`
- Modify: `docs/decisions/DECISION_LOG.md`, `docs/decisions/ADR-0028-public-b2c-marketplace.md`, `docs/marketplace/MARKETPLACE.md` (row DL-08), `docs/product/PRODUCT_DIRECTION_GUIDE.md` (Change History), `docs/architecture/ARCHITECTURE_GUIDE.md`
- Add: `docs/superpowers/specs/2026-12-24-central-payment-design.md`, this plan

- [ ] **Step 1: Confirm the number is free**

Run: `git fetch origin main && git ls-tree --name-only origin/main docs/decisions/ | tail -5`
Expected: the last ADR is 0045. If 0046 is taken, use the next number everywhere in this plan.

- [ ] **Step 2: Write ADR-0046**

Status: Accepted (owner, 2026-12-24); implementation in stages. Use the sections required by `docs/AGENTS.md`. It must state:
- The buyer pays Aladdin by InstaPay or cash; card later on the same ledger.
- Aladdin's courier delivers by default; a showroom delivers itself only when an admin allows it.
- Showroom share = products − commission + delivery fee (only if it delivers itself). Balance = share − cash it collected.
- Settings are versioned; an order keeps the terms it was placed with; changes affect new orders only.
- Supersedes DL-08 and the seller-collects part of ADR-0028. Agrees with DL-15 (Aladdin receives the money).
- Deferred: card gateway, automatic payouts, shipping-company integration.
- Consequence: the published Terms say Aladdin does not collect payments between users; they change with the refund policy in stage 7. A lawyer must confirm whether a licence or a contract with a payment company is needed, and whether article 17 or 40 of Law 181/2018 governs change-of-mind shipping.

- [ ] **Step 3: Link both ways**

Add one line under the status of ADR-0028 and in the DL-08 row, "Superseded by ADR-0046 for collection and delivery; the current code still follows this until stage 3". Add the ADR to `DECISION_LOG.md`, a `2026-12-24` entry to the Product Direction Guide Change History (approved by the owner), and a short note to the Architecture Guide.

- [ ] **Step 4: Commit**

```bash
git add docs/decisions docs/marketplace/MARKETPLACE.md docs/product/PRODUCT_DIRECTION_GUIDE.md docs/architecture/ARCHITECTURE_GUIDE.md docs/superpowers/specs/2026-12-24-central-payment-design.md docs/superpowers/plans/2026-12-24-central-payment-stage-1.md
git commit -m "docs: ADR-0046, buyers pay Aladdin for marketplace orders"
```

---

### Task 2: Settings in the database

**Files:**
- Create: `supabase/migrations/20261225090001_marketplace_payments_foundation.sql` (must be newer than the newest migration on `main`; rename if needed)
- Create: `supabase/tests/496_marketplace_payment_settings_test.sql`
- Modify: `supabase/tests/85_admin_platform_account_preparation_test.sql:201` (add the two new keys to the exclusion list; the count stays 25)

**Interfaces:**
- Produces table `public.marketplace_payment_settings_versions (version integer primary key, settings jsonb not null, reason text not null, created_by uuid, created_at timestamptz not null default now())`. `created_by` has no foreign key (audit outlives accounts) and is null only for version 1.
- Produces functions:
  - `app.marketplace_payment_settings_check(p jsonb) returns void`
  - `app.marketplace_payment_settings_current() returns public.marketplace_payment_settings_versions` (highest version; later stages read it)
  - `public.admin_marketplace_payment_settings() returns jsonb`: `{version, settings, history: [{version, at, actor_name, reason, changes: [{key, from, to}]}]}`, newest first, 50 at most
  - `public.admin_marketplace_payment_settings_save(p_settings jsonb, p_expected_version integer, p_reason text) returns integer` (the new version)
- Errors, errcode `22023`: `invalid payment settings: <key>`, `stale settings`, `no changes`, `a reason of 3-500 characters is required` (from `app.site_content_reason`). Permission: `42501`.

**The document.** Exactly these keys, no more and no fewer. The first version holds the start values:

| Key | Type and limits | Start |
|---|---|---|
| `commission_percent` | number 0 to 50, at most 2 decimals | 5 |
| `hold_days` | whole 0 to 60 | 14 |
| `payout_cycle` | `daily`, `weekly_thursday`, `twice_monthly`, `monthly` | `weekly_thursday` |
| `self_delivery` | `none`, `approved`, `all` | `approved` |
| `auto_deduct` | boolean | true |
| `max_owed_egp` | whole 0 to 100000 | 2000 |
| `owed_grace_days` | whole 0 to 60 | 7 |
| `owed_action` | `stop_cash`, `stop_selling`, `notice` | `stop_cash` |
| `cash_refund_by` | `aladdin`, `seller` | `aladdin` |
| `cash_refund_days` | whole 1 to 14 | 3 |
| `deposit_enabled` | boolean | true |
| `deposit_percent` | whole 5 to 90 | 30 |
| `pickup_enabled` | boolean | true |
| `change_mind_deduct` | `both`, `return_only`, `none` | `both` |
| `change_mind_bearer` | `carrier`, `seller`, `aladdin` | `carrier` |
| `refused_bearer` | same | `carrier` |
| `refused_cash_limit` | whole 0 to 10 (0 = never stop) | 2 |
| `defect_bearer` | same as above | `seller` |
| `damage_bearer` | same as above | `carrier` |

- [ ] **Step 1: Write the pgTAP test**

Copy the fixtures and the `pg_temp.act_as` / `pg_temp.back` helpers from `480_subscription_plans_test.sql` (55555555 Administrator, 11111111 made Super Admin, 70000001 not an admin). Assertions:

```sql
-- shape
select is((select version from app.marketplace_payment_settings_current()), 1, 'version 1 is seeded');
select is((select settings ->> 'commission_percent' from app.marketplace_payment_settings_current()), '5', 'commission starts at 5');
select is((select count(*)::int from app.marketplace_payment_settings_current() c, jsonb_object_keys(c.settings)), 19, 'nineteen settings');
-- no client role has any privilege on the table; RLS is on; anon executes neither admin function; helpers are closed
-- as 70000001: read and save both throw 42501
-- as 55555555 (Administrator): read lives, save throws 42501
-- as 11111111 (Super Admin), with t.s = the current settings:
select is(public.admin_marketplace_payment_settings_save(current_setting('t.s')::jsonb || '{"commission_percent":7.5}', 1, 'the accountant asked'), 2, 'a save is the next version');
select is(public.admin_marketplace_payment_settings() #> '{history,0,changes}', '[{"key":"commission_percent","from":5,"to":7.5}]'::jsonb, 'history names what changed');
select throws_ok($$ select public.admin_marketplace_payment_settings_save(current_setting('t.s')::jsonb, 1, 'an old page') $$, '22023', 'stale settings', 'a stale save is refused');
select throws_ok($$ select public.admin_marketplace_payment_settings_save((public.admin_marketplace_payment_settings() -> 'settings'), 2, 'nothing new') $$, '22023', 'no changes', 'an equal save is refused');
```

Add one `throws_ok` with `invalid payment settings: <key>` for each of: `commission_percent` 50.01, -1, 1.234 and `"5"` (a string); `hold_days` 1.5; `deposit_percent` 4; `cash_refund_days` 0; `payout_cycle` `"hourly"`; `auto_deduct` `"yes"`; `defect_bearer` `"buyer"`; a missing key; an extra key; and a JSON array instead of an object (`invalid payment settings: document`). Finish with: an empty reason is refused, and `update` and `delete` on the table as the owner throw `23514`.

- [ ] **Step 2: Write the migration, part 1**

- Insert the two permissions (`sort_order` 118 and 119, resource `marketplace_payments`, actions `view` and `manage`) and their locked role rows, as in `20261220100001` section 1.
- The check compares the key set exactly, then each value. Test `jsonb_typeof` before casting, so a wrong type gives the named error and not a cast error.
- Append-only trigger: reuse `app.site_content_append_only()`. RLS on, `revoke all` on the table from `public, anon, authenticated, service_role`, no policy.
- Save: permission → `app.site_content_reason` → `pg_advisory_xact_lock(hashtext('marketplace_payment_settings'))` → compare the version → check the document → refuse equal content → insert `version + 1`.
- `changes` is computed by comparing each version with the one before it. Version 1 has an empty list.
- `actor_name` uses the same expression as `admin_marketplace_platform_status` in `20261123130001` (line 122).
- `revoke all` on every function; `grant execute` on the two `public.admin_*` functions to `authenticated` only.

- [ ] **Step 3: Update test 85, then commit**

```bash
git add supabase/migrations/20261225090001_marketplace_payments_foundation.sql supabase/tests/496_marketplace_payment_settings_test.sql supabase/tests/85_admin_platform_account_preparation_test.sql
git commit -m "feat: versioned marketplace payment settings"
```

The tests run in CI in Task 6.

---

### Task 3: Ledger in the database

**Files:**
- Modify: `supabase/migrations/20261225090001_marketplace_payments_foundation.sql` (part 2)
- Create: `supabase/tests/497_marketplace_ledger_test.sql`
- Create: `docs/database/marketplace-ledger.md`

**Interfaces:**
- Table `public.marketplace_ledger_transactions`: `id uuid primary key`, `kind text not null` (check `^[a-z][a-z_]{2,59}$`), `order_id uuid references marketplace_orders on delete restrict`, `idempotency_key text not null unique` (3 to 200 characters), `request_hash text not null`, `reverses_id uuid unique references marketplace_ledger_transactions on delete restrict`, `actor_user_id uuid`, `note text` (at most 500), `created_at timestamptz`.
- Table `public.marketplace_ledger_entries`: `id bigint identity`, `transaction_id uuid not null references ... on delete restrict`, `account text not null`, `seller_organization_id uuid references organizations on delete restrict`, `courier_user_id uuid`, `amount_egp numeric(14,2) not null check (amount_egp <> 0)`. Indexes on `transaction_id`, on `seller_organization_id` and on `courier_user_id` (the last two partial, where not null).
- Functions, all in `app`, executable by no client role (later stages call them from their own `SECURITY DEFINER` functions):
  - `app.marketplace_ledger_post(p_kind text, p_order_id uuid, p_key text, p_entries jsonb, p_actor uuid default null, p_note text default null) returns uuid`
  - `app.marketplace_ledger_reverse(p_transaction_id uuid, p_key text, p_actor uuid, p_note text) returns uuid`
  - `app.marketplace_ledger_seller_balance(p_organization_id uuid) returns numeric`: positive = Aladdin owes the showroom, negative = the showroom owes Aladdin
  - `app.marketplace_ledger_courier_cash(p_user_id uuid) returns numeric`: cash still with the courier
- `p_entries`: `[{"account": "...", "amount": 100.00, "seller": "<uuid>", "courier": "<uuid>"}]`, at least two lines, sum exactly 0.
- Errors, errcode `22023`: `mp:ledger_unbalanced`, `mp:ledger_entry_invalid`, `mp:ledger_key_conflict`, `mp:ledger_already_reversed`, `mp:ledger_not_reversible`, `mp:ledger_not_found`.

**Accounts and sign.** Positive is a debit (an asset or a cost grows), negative is a credit (a debt or income grows).

| Account | Meaning | Needs |
|---|---|---|
| `platform_cash` | money Aladdin has received | nothing |
| `courier_cash` | cash a courier has not handed over | `courier` |
| `buyer_held` | the buyer's money, not yet earned by anyone | an order |
| `seller_payable` | what Aladdin owes the showroom (credit), or the reverse (debit) | `seller` |
| `commission_income` | Aladdin's commission | nothing |
| `delivery_income` | delivery fees Aladdin keeps | nothing |
| `shipping_cost` | shipping Aladdin decided to bear | nothing |

A `seller` or `courier` on an account that does not take one is `mp:ledger_entry_invalid`, and so is `buyer_held` without an order.

- [ ] **Step 1: Write the pgTAP test**

Use the spec's order: products 9,800, delivery 200, commission 490. Create the minimum showroom and orders the same way as `300_marketplace_checkout_order_model_test.sql`. One order per case:

| Case | Transactions (account amount) | Expected |
|---|---|---|
| Aladdin's courier, cash | collect: `courier_cash` 10000, `buyer_held` −10000 · handover: `platform_cash` 10000, `courier_cash` −10000 · settle: `buyer_held` 10000, `seller_payable` −9310, `commission_income` −490, `delivery_income` −200 | showroom +9310; courier 10000 after collect, 0 after handover |
| Showroom delivers, cash | collect: `seller_payable` 10000, `buyer_held` −10000 · settle: `buyer_held` 10000, `seller_payable` −9510, `commission_income` −490 | showroom −490 |
| Showroom delivers, deposit | deposit: `platform_cash` 2940, `buyer_held` −2940 · collect: `seller_payable` 7060, `buyer_held` −7060 · settle as above | showroom +2450 |

After every case: the sum of all entries is 0, and the order's `buyer_held` is 0. Also assert:

```sql
-- same key, same content: the same id, one row
-- same key, different amount: mp:ledger_key_conflict
-- sum 0.01 instead of 0: mp:ledger_unbalanced
-- one line; amount 0; amount 1.234; unknown account; seller_payable without seller; platform_cash with seller: mp:ledger_entry_invalid
-- reverse the settle: the balance returns to what it was; a second reverse with another key: mp:ledger_already_reversed
-- reverse a reversal: mp:ledger_not_reversible; reverse an unknown id: mp:ledger_not_found
-- repeat a reverse with its own key: the same id
-- update and delete on both tables: 23514
-- no client role (anon, authenticated, service_role) can read the tables or execute any app.marketplace_ledger_* function
```

- [ ] **Step 2: Write the migration, part 2**

`request_hash = md5(jsonb_build_array(p_kind, p_order_id, p_entries)::text)`. Insert the transaction with `on conflict (idempotency_key) do nothing`; when no row came back, select the existing one, compare the hash, and return its id or raise `mp:ledger_key_conflict`. This keeps two simultaneous calls safe without a lock. `reverse` locks the original row `for update`, then writes the same entries with opposite signs and kind `reversal`. Both tables: append-only trigger, RLS on, everything revoked including `service_role`, no policy.

- [ ] **Step 3: Write `docs/database/marketplace-ledger.md`**

The accounts table, the sign rule, the three examples above, "every writer goes through `app.marketplace_ledger_post`", and "a mistake is corrected with a reversal, never an edit".

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20261225090001_marketplace_payments_foundation.sql supabase/tests/497_marketplace_ledger_test.sql docs/database/marketplace-ledger.md
git commit -m "feat: append-only marketplace ledger"
```

---

### Task 4: Settings model and server action

**Files:**
- Create: `frontend/src/lib/marketplace/payment-settings.ts`, `frontend/src/lib/marketplace/payment-settings.test.ts`
- Create: `frontend/src/server/actions/marketplace-payment-settings.ts`, `frontend/src/server/actions/marketplace-payment-settings.test.ts`
- Modify: `frontend/src/types/database.types.ts` (hand-add three tables and two RPCs), `frontend/src/lib/permissions/admin.ts`, `frontend/src/lib/i18n/messages/ar.ts`, `frontend/src/lib/i18n/messages/en.ts`

**Interfaces:**
- Produces from `payment-settings.ts`:
  - `paymentSettingsSchema` (zod, `.strict()`, the table in Task 2) and `type PaymentSettings`
  - `PAYMENT_SETTINGS_START: PaymentSettings` (the start values, for tests)
  - `parseSettingNumber(raw: string, decimals: 0 | 2): number | null` (Arabic digits and `٫` accepted; null when empty or malformed)
  - `settingsExample(s: PaymentSettings, delivered: string): { holdEnds: string; payoutOn: string; commission: number; changeMindRefund: number }` with ISO dates, for products 9,800, delivery 200 and return shipping 200
- Produces `savePaymentSettingsAction(settings: unknown, version: number, reason: string): Promise<{ ok: boolean; code: string }>`
- Codes: `marketplacePayments.saved`, and `marketplacePayments.errors.` + `forbidden`, `stale`, `reason`, `unchanged`, `invalid`, `unavailable`.

- [ ] **Step 1: Write the failing tests**

```ts
expect(paymentSettingsSchema.parse(PAYMENT_SETTINGS_START)).toEqual(PAYMENT_SETTINGS_START);
expect(Object.keys(PAYMENT_SETTINGS_START)).toHaveLength(19);
it.each([["commission_percent", 50.01], ["commission_percent", 1.234], ["hold_days", 1.5], ["deposit_percent", 4], ["cash_refund_days", 0], ["payout_cycle", "hourly"]])("refuses %s = %s", (key, value) => {
  expect(paymentSettingsSchema.safeParse({ ...PAYMENT_SETTINGS_START, [key]: value }).success).toBe(false);
});
expect(parseSettingNumber("٧٫٥", 2)).toBe(7.5);
expect(parseSettingNumber("7.5", 0)).toBeNull();
expect(parseSettingNumber("", 0)).toBeNull();
expect(parseSettingNumber("-1", 0)).toBeNull();
// delivered Sunday 2026-12-27, hold 14 days: held through 2027-01-10; the next Thursday is 2027-01-14
expect(settingsExample(PAYMENT_SETTINGS_START, "2026-12-27")).toEqual({ holdEnds: "2027-01-10", payoutOn: "2027-01-14", commission: 490, changeMindRefund: 9600 });
expect(settingsExample({ ...PAYMENT_SETTINGS_START, change_mind_deduct: "return_only" }, "2026-12-27").changeMindRefund).toBe(9800);
expect(settingsExample({ ...PAYMENT_SETTINGS_START, change_mind_deduct: "none" }, "2026-12-27").changeMindRefund).toBe(10000);
expect(settingsExample({ ...PAYMENT_SETTINGS_START, payout_cycle: "daily" }, "2026-12-27").payoutOn).toBe("2027-01-11");
expect(settingsExample({ ...PAYMENT_SETTINGS_START, payout_cycle: "twice_monthly" }, "2026-12-27").payoutOn).toBe("2027-01-15");
expect(settingsExample({ ...PAYMENT_SETTINGS_START, payout_cycle: "monthly" }, "2026-12-27").payoutOn).toBe("2027-02-01");
```

The payout is the first matching day strictly after the hold ends. Compute in UTC so the machine's time zone changes nothing.

For the action, follow `plans.test.ts`: a valid save calls `admin_marketplace_payment_settings_save` with `{ p_settings, p_expected_version, p_reason }` and revalidates `/admin/marketplace/payments`; an invalid document never reaches the database; each database error maps to its code; every code exists in `ar` and `en`; `requirementFor("/admin/marketplace/payments")` is `marketplace_payments.view`.

- [ ] **Step 2: Run them and see them fail**

Run: `npx --yes pnpm@9.0.0 vitest run src/lib/marketplace/payment-settings.test.ts src/server/actions/marketplace-payment-settings.test.ts`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement**

Add both permission keys after `marketplace_returns.review`, and the route rule. Add the resource name and the two permission descriptions beside those of `marketplace_returns` in both message files, and the `marketplacePayments` block with the codes above.

- [ ] **Step 4: Run them and see them pass, then commit**

Run the same command. Expected: PASS.

```bash
git add frontend/src/lib/marketplace frontend/src/server/actions/marketplace-payment-settings.ts frontend/src/server/actions/marketplace-payment-settings.test.ts frontend/src/types/database.types.ts frontend/src/lib/permissions/admin.ts frontend/src/lib/i18n/messages
git commit -m "feat: marketplace payment settings model and save action"
```

---

### Task 5: Admin page

**Files:**
- Create: `frontend/src/app/admin/marketplace/payments/page.tsx`
- Create: `frontend/src/features/admin/marketplace/payment-settings.tsx` (the form), `frontend/src/features/admin/marketplace/payment-settings-history.tsx`, `frontend/src/features/admin/marketplace/payment-settings.test.tsx`
- Modify: `frontend/src/components/admin/admin-nav.tsx` (after the returns link, `MoneyIcon`, key `marketplacePayments.title`), `frontend/src/lib/i18n/messages/ar.ts`, `frontend/src/lib/i18n/messages/en.ts`

**Interfaces:**
- Consumes: Task 2's `admin_marketplace_payment_settings`, everything from Task 4.
- Produces: `PaymentSettingsForm({ settings, version, canManage, today }: { settings: PaymentSettings; version: number; canManage: boolean; today: string })` and `PaymentSettingsHistory({ items, locale })`.

**What the page shows.** Visual reference: the "الإعدادات" screen in `docs/product/drafts/payment-mockup.html`, built from the Admin design tokens and `components/ui` controls, not from the mockup's CSS. The Arabic labels and choices are the mockup's; English is a plain translation. Cards in this order:

1. العمولة
2. متى يستلم المعرض مبلغه؟
3. من يوصّل؟ (the choice only; approving a showroom comes in stage 4)
4. إذا حصّل المعرض الكاش بنفسه
5. مرتجع دفعه الزبون كاش للمعرض
6. الشحن عند الإرجاع أو الرفض
7. العربون
8. الاستلام من المعرض
9. مثال بهذه الإعدادات (live)
10. سبب التغيير + حفظ الإعدادات, then سجل التغييرات

A notice at the top: «هذه الإعدادات محفوظة ولا تؤثر على الطلبات الآن. يبدأ العمل بها عند تشغيل الدفع لعلاء الدين.» / "These settings are saved but do not affect orders yet. They take effect when paying Aladdin goes live."

- [ ] **Step 1: Write the failing component tests**

- Save is disabled until a value changes **and** the reason has at least 3 characters.
- Typing `٧٫٥` in the commission and saving calls the action with `commission_percent: 7.5` and the version it was given.
- `51` in the commission shows a message naming 0 and 50, linked with `aria-describedby`, sets `aria-invalid`, and keeps Save disabled.
- Turning the deposit off hides its percentage; saving still sends `deposit_percent: 30`.
- `change_mind_deduct: "both"` hides the "who bears the rest" choice; `none` shows it.
- The fixed rule about defective products is shown as text with no control.
- `hold_days` of 7 shows the 14-day warning and still allows saving.
- A stale result shows its message and keeps what was typed.
- Without `canManage` every control is disabled and there is no reason field or Save button.
- History shows «العمولة: من ٥٪ إلى ٧٫٥٪», the reason and the name; the first version reads as the start values.

- [ ] **Step 2: Run and see them fail**

Run: `npx --yes pnpm@9.0.0 vitest run src/features/admin/marketplace/payment-settings.test.tsx`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement the form, the history and the page**

The page follows `app/admin/plans/page.tsx`: `requireAdminRoute("/admin/marketplace/payments")`, one RPC, parse with `paymentSettingsSchema`, a refusal panel on error, `can(access, "marketplace_payments.manage")` for `canManage`. Pass the Cairo date as `today` from the server, so server and browser render the same example. Key the form on `version`, so a successful save shows the new state.

- [ ] **Step 4: Run and see them pass, then the full checks**

Run these at the same time:

```bash
npx --yes pnpm@9.0.0 vitest run
npx --yes pnpm@9.0.0 typecheck
npx --yes pnpm@9.0.0 lint
```

Expected: all pass. If a failure also exists on `origin/main`, name it in the PR.

- [ ] **Step 5: Look at it**

There is no local database, so render the form and history with `PAYMENT_SETTINGS_START` in a temporary route, which is never committed. Take screenshots with Playwright at 320, 768 and 1440 px, Arabic and English, light and dark. Check that `scrollWidth` never exceeds the window, keyboard order follows the cards, and focus is visible. Delete the route; `git status` must not show it.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/app/admin/marketplace/payments frontend/src/features/admin/marketplace frontend/src/components/admin/admin-nav.tsx frontend/src/lib/i18n/messages
git commit -m "feat: marketplace payment settings page for admins"
```

---

### Task 6: Permission contract, CI and records

**Files:**
- Create: `supabase/permissions/20261225090001.json`
- Modify: `docs/operations/AGENT_WORK_LOG.md`, `docs/operations/RUNTIME_STATE.md`

- [ ] **Step 1: Write the permission contract**

A full snapshot: copy the newest contract, set `version` and `source`, and add the eight functions of Tasks 2 and 3. Each `app.*` helper copies the entry of `app.plans_apply(jsonb)`; each `public.admin_*` function copies the entry of `public.admin_plans_save_draft(jsonb, integer)`. Correct every field that differs (signature, volatility, `SECURITY DEFINER`). Change no existing entry.

Run: `node --test scripts/migration-policy.test.mjs`, and compare the new file with the previous one.
Expected: tests pass; the difference is `version`, `source` and exactly eight added functions.

- [ ] **Step 2: Records**

RUNTIME_STATE: the new migration is applied to no hosted database; also record that Production runs frontend version `301bc23b-f9e5-41ed-8971-cdd346cb7ebd` (commit `7f494417`), promoted by the owner, with `5c89eb3a` as the previous version. Work log: one entry with the commands run and their results, and stages 2 to 7 listed as unfinished.

- [ ] **Step 3: Review the whole branch**

Read the diff against `origin/main` with the Review Focus list beside it. Fix what matters, each fix with a test that failed first.

- [ ] **Step 4: Commit, then ask the owner before pushing**

```bash
git add supabase/permissions/20261225090001.json docs/operations/AGENT_WORK_LOG.md docs/operations/RUNTIME_STATE.md
git commit -m "docs: permission contract and records for central payment stage 1"
```

After the owner says yes: push, open the PR, and wait for `supabase-rls` (it runs tests 85, 496 and 497 on a clean database, twice), `migration-policy`, `frontend` and `docs`. Merging and applying to Acceptance are separate steps that each need the owner's word.

**Done when:** CI is green, and after the owner approves applying it to Acceptance, the owner changes the commission on the preview site and sees the change, the reason and their name in the history.
