# One account 1B-2: confirmed numbers, branch addresses with recipient, business checkout

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (native) or superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A business account can confirm its numbers by WhatsApp code, keep a recipient on each branch address, and place a Marketplace order with that address, all under its own URLs.

**Architecture:** Additive migrations: confirmed numbers per organization behind the existing phone verification authority, recipient columns on `business_addresses`, and one destination helper used by checkout quote and confirm. The web app reuses the existing OTP service, the address form and the checkout page.

**Tech Stack:** Supabase Postgres (RLS, `security definer` RPCs, pgTAP on CI), Next.js App Router, TypeScript strict, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-20-one-account-1b-profile-addresses-checkout-design.md` (1B-2)

## Global Constraints

- Owner decision 2026-12-20: the WhatsApp number buyers see is the business number by default; the owner may later give a different one and confirm it. Onboarding never asks for a code (owner decision 2026-12-20: keep it short): the typed number is stored as needing confirmation, is confirmed later from the profile, and counts in the account completion percentage. A mobile sign-up number is already confirmed. Buyers see the number once it is confirmed.
- Mobile numbers only, stored E.164. Any new number is confirmed by code before it is used.
- Confirming a number never makes it a sign-in method. `profiles.phone_e164` is not written by anything here.
- The WhatsApp Worker is not changed: it accepts only `primary_proof` / `signup_proof`, so business codes are delivered with `primary_proof` and separated by the MAC purpose.
- Owner decision 2026-12-20: a personal account may also give another recipient number and confirm it by code. It is kept apart from the sign-in number and never becomes a way to sign in. The own verified mobile stays accepted without a new code.
- Business pages live under `/<type>/…`; no `/home` link or exception for a business account.
- New migrations only, each with a `supabase/permissions/<version>.json` contract and pgTAP. No row is changed or deleted. No local Docker: database tests run on CI.
- Every UI string in Arabic and English.
- Buyer on behalf of the business: `org.manage` or `branch.manage`. Members come with plan 4.

## Review Focus

1. A code requested for organization A is verified while the caller no longer manages A: must answer `invalid`, confirm nothing.
2. The recipient number is edited after it was confirmed: the new number is unconfirmed and checkout refuses it.
3. A checkout session holds a branch address whose branch was deactivated or deleted before confirm: confirm refuses with `address_missing`.
4. WhatsApp sending is off or fails: the screen says it is unavailable; nothing is marked confirmed.
5. A person who manages no organization passes a branch address id to checkout: treated as `address_missing`.

---

### Task 1: Confirmed numbers of an organization (database)

**Files:**
- Create: `supabase/migrations/20261221090001_organization_confirmed_phones.sql`, `supabase/permissions/20261221090001.json`, `supabase/tests/488_organization_confirmed_phones_test.sql`

**Interfaces (produces):**
- `app.organization_confirmed_phones(organization_id uuid, phone_e164 text, confirmed_by uuid, confirmed_at timestamptz, primary key (organization_id, phone_e164))`: RLS on, no grants.
- `app.phone_verification_challenges` gains `organization_id uuid`; `purpose` allows `business_proof`, which requires `organization_id`.
- `app.organization_phone_is_confirmed(p_org uuid, p_e164 text) returns boolean`: a row above, or the verified `profiles.phone_e164` of an active `org.manage` member.
- `public.organization_confirmed_phones(p_org_id uuid) returns text[]`: `authenticated`, `org.manage` or `branch.manage`.
- `public.phone_verification_start_org(p_user_id uuid, p_org_id uuid, p_phone text, p_challenge_id uuid, p_kid text, p_code_mac text, p_ip_key text) returns jsonb`: `service_role` only; same config switch, user lock, cooldown, hourly, daily and IP limits as `phone_verification_start`; statuses `challenge_created | already_verified | rate_limited | unavailable`.
- `public.phone_verification_verify_org(p_user_id uuid, p_org_id uuid, p_challenge_id uuid, p_candidates jsonb, p_ip_key text) returns jsonb`: `service_role` only; statuses `verified | invalid | rate_limited | unavailable`.

- [ ] Write pgTAP 488 asserting: authority disabled → `unavailable`; a non-member → `unavailable` and no row; owner start → `challenge_created` with `phone_e164` = the requested number; wrong MAC → `invalid`; right MAC → `verified` and `organization_phone_is_confirmed` true; second use → `invalid`; capability removed between start and verify → `invalid`; `profiles.phone_verified_at` unchanged; the owner's verified sign-in number counts as confirmed with no row; `anon` and `authenticated` cannot execute start or verify.
- [ ] Write the migration. Copy limits and lock order from `supabase/migrations/20261030090001_phone_verification_authority.sql`; audit with the existing `phone_verification.started` / `.completed` actions and `organization_id` in the metadata.
- [ ] Write the permission contract; run `node --test scripts/migration-permission-gate.test.mjs` → pass.
- [ ] Commit `feat: an organization confirms its numbers by code`.

### Task 2: Branch recipient and business checkout (database)

**Files:**
- Create: `supabase/migrations/20261221090002_business_checkout.sql`, `supabase/permissions/20261221090002.json`, `supabase/tests/489_business_checkout_test.sql`
- Modify: `supabase/tests/241_business_addresses_test.sql` (only if a shape assertion changes)

**Interfaces:**
- Consumes: `app.organization_phone_is_confirmed` (Task 1).
- `business_addresses` gains `recipient_first_name`, `recipient_last_name` (1..40), `recipient_phone_e164`: all three or none.
- `business_address_save(p_org, p_branch, p_address)` accepts the three keys, same signature; absent keys keep the stored values.
- `marketplace_orders.business_address_id uuid references public.business_addresses on delete set null`; `address_id` stays null for these orders.
- `app.marketplace_checkout_destination(p_buyer uuid, p_address_id uuid)` returns one row: the buyer's own address, or a branch address of an active branch where the buyer has `org.manage` or `branch.manage`; columns `source ('personal'|'business')`, place, street and pin fields, `recipient_name`, `recipient_phone`, `phone_ok`.
- `app.marketplace_checkout_quote` and `public.marketplace_checkout_confirm` read only that helper (signatures unchanged). New missing code `recipient_missing`.
- Pickup: the buyer's verified profile phone, else the managed organization's confirmed `contact_phone` (name = business name).

- [ ] Write pgTAP 489 asserting: owner's branch address with confirmed recipient → `ready`; no recipient → `recipient_missing`; unconfirmed number → `phone_unverified`; number edited after confirming → `phone_unverified`; deactivated branch → `address_missing`; a stranger's use of the id → `address_missing`; a confirmed order stores `business_address_id`, recipient name and phone and the address snapshot; pickup by a business with only a confirmed contact number → ready; personal cases of test 300 still pass.
- [ ] Write the migration, contract; run the permission gate test → pass.
- [ ] Commit `feat: a business buys to its branch address`.

### Task 2b: A personal account confirms another recipient number

**Files:**
- Create: `supabase/migrations/20261221090003_personal_confirmed_phones.sql`, `supabase/permissions/20261221090003.json`, `supabase/tests/490_personal_confirmed_phones_test.sql`

**Interfaces (produces):**
- `app.user_confirmed_phones(user_id uuid, phone_e164 text, confirmed_at timestamptz, primary key (user_id, phone_e164))`: RLS on, no grants.
- `app.phone_verification_challenges.purpose` also allows `extra_proof` (no organization).
- `public.phone_verification_start_extra(p_user_id uuid, p_phone text, p_challenge_id uuid, p_kid text, p_code_mac text, p_ip_key text)` and `public.phone_verification_verify_extra(p_user_id uuid, p_challenge_id uuid, p_candidates jsonb, p_ip_key text)`: `service_role` only; same limits and statuses as Task 1.
- `app.marketplace_buyer_phone_is_verified(p_user, p_e164)` also true for a row above.

- [ ] Write pgTAP 490 asserting: right code → the number counts for that user only; another user with the same number stays unconfirmed; `profiles.phone_e164` and `phone_verified_at` unchanged; a personal address with a confirmed other number passes checkout; editing it to a new number → `phone_unverified`.
- [ ] Write the migration and contract; run the permission gate test → pass; commit `feat: a personal account confirms a recipient number`.

### Task 3: Confirm a business number from the app (server)

Also the personal pair from Task 2b: MAC purpose `extra_proof`, `service.startExtra` / `verifyExtra`, `startExtraPhoneVerification(e164)` / `verifyExtraPhone(challengeId, code)`.

**Files:**
- Modify: `frontend/src/server/phone-verification/otp.ts`, `service.ts`, `frontend/src/server/actions/phone-verification.ts`, `frontend/src/server/queries/business-account.ts`, `frontend/src/types/database.types.ts`
- Test: the matching `*.test.ts`

**Interfaces (produces):**
- `OtpContext` gains `{ purpose: "business_proof"; userId: string; challengeId: string }`.
- `service.startBusiness(userId, orgId, e164, clientIp): Promise<StartOutcome>` and `service.verifyBusiness(userId, orgId, challengeId, code, clientIp): Promise<VerifyOutcome>`; transport purpose `"primary_proof"`.
- `startBusinessPhoneVerification(orgId: string, e164: string)` and `verifyBusinessPhone(orgId: string, challengeId: string, code: string)`: `Promise<PhoneVerificationActionResult>`; the user id always from the session.
- `loadBusinessAccount().phoneVerified` = `contactPhone` is in `organization_confirmed_phones`.

- [ ] Tests: disabled → `unavailable`, no RPC; MAC of a business code does not verify as `primary_proof`; transport failure → challenge invalidated, `unavailable`; action rejects a non-E.164 number and a signed-out caller.
- [ ] Implement; `vitest run src/server` and `tsc --noEmit` → pass.
- [ ] Commit.

### Task 4: Confirm panel on the profile and on addresses

**Files:**
- Modify: `frontend/src/features/marketplace/addresses/phone-verify-panel.tsx`, `frontend/src/features/profile/business-profile.tsx`
- Test: `frontend/src/features/profile/business-profile.test.tsx`, new `phone-verify-panel.test.tsx`

**Interfaces:** `PhoneVerifyPanel({ onVerified?, business?: { orgId: string; e164: string } })`: with `business` it calls the Task 3 actions, otherwise unchanged.

- [ ] Tests: an unconfirmed business number shows "Not confirmed" plus "Send code"; a confirmed one shows "Confirmed" and no panel; `unavailable` shows the existing unavailable message.
- [ ] Implement; tests pass; commit.

### Task 5: Addresses with "who receives the order"

**Files:**
- Modify: `frontend/src/features/marketplace/addresses/{address-form.tsx,business-addresses.tsx,address-model.ts}`, `frontend/src/server/{actions,queries}/business-addresses.ts`, `frontend/src/features/organization/business-addresses-page.tsx`
- Test: `business-addresses.test.tsx`, `address-model.test.ts`

**Interfaces:** `businessAddressDraftSchema` takes the recipient fields (all three or none); `AddressForm` shows the recipient section for a business, number prefilled from a new prop `defaultRecipientPhone: string | null`; cards show name, number, "Confirmed / Not confirmed" and the confirm panel; `?from=checkout` shows "Back to checkout" (fixed target, never read from the URL).

- [ ] Tests: saving sends the three keys; recipient number prefilled with the account number; a card with an unconfirmed number offers the panel; a member without branch rights sees no edit or confirm.
- [ ] Implement; tests pass; commit.

### Task 6: Checkout for a business account

**Files:**
- Modify: `frontend/src/app/market/checkout/page.tsx`, `frontend/src/features/marketplace/checkout/{checkout-page.tsx,checkout-phone-step.tsx,checkout-copy.ts}`, `frontend/src/app/home/(account)/addresses/page.tsx`
- Test: `checkout-page.test.tsx`, `checkout-phone-step.test.tsx`, `addresses/page.test.tsx`

**Interfaces:** `CheckoutPage` gains `base: string` (`accountBase()`) and `business: { orgId: string; contactPhone: string | null } | null`. For a business the addresses are `loadBusinessAddresses(orgId)`; "Add address" → `${base}/addresses?from=checkout`, "Change number" → `${base}/profile?from=checkout`.

A personal buyer whose chosen recipient number is not the account number gets the confirm panel (Task 3 personal pair) in place of the "account mobile only" notice; the personal address page offers it on the card too.

- [ ] Tests: a business sees branch addresses and no `/home` link; `recipient_missing` links to `${base}/addresses?from=checkout`; `phone_unverified` offers the business panel for the recipient number; a personal buyer can confirm another recipient number from checkout; `/home/addresses?from=checkout` is `notFound` for a business.
- [ ] Implement; full `vitest run`, `tsc --noEmit`, `eslint .` → pass; commit.

### Task 7: The WhatsApp number buyers see

**Files:**
- Create: `supabase/migrations/20261221090004_business_whatsapp_number.sql`, `supabase/permissions/20261221090004.json`, `supabase/tests/491_business_whatsapp_number_test.sql`
- Modify: `frontend/src/features/organization/organization-contact-card.tsx`
- Test: `organization-contact-card` tests

**Interfaces:**
- Consumes: `app.organization_phone_is_confirmed` (Task 1), `app.user_confirmed_phones` (Task 2b), `PhoneVerifyPanel` (Task 4).
- `marketplace_public_product_contact` (unchanged signature) returns `organization_contacts.whatsapp_e164` if confirmed, else `organizations.contact_phone` if confirmed, else null.
- Contact card: WhatsApp field optional, hint "Leave empty to use the business number"; a different, unconfirmed number shows the confirm panel and "Not confirmed".

- [ ] Write pgTAP 491 asserting: no WhatsApp number → the confirmed business number; a confirmed different number wins; an unconfirmed different number → the business number; neither confirmed → null; a draft product still returns no row.
- [ ] UI tests: the card shows the hint; a different unconfirmed number shows the panel. Onboarding is not changed.
- [ ] Implement; permission gate, `vitest run`, `tsc --noEmit`, `eslint .` → pass; commit.

### Task 8: A completion percentage for a business account

A business account shows no percentage today, and `app.profile_completion` counts a person's fields (username, avatar, display name).

**Files:**
- Create: `supabase/migrations/20261221090005_business_completion.sql`, `supabase/permissions/20261221090005.json`, `supabase/tests/492_business_completion_test.sql`
- Modify: the business home of each business type and `frontend/src/features/profile/business-profile.tsx`
- Test: the matching component tests

**Interfaces:**
- `app.profile_completion(p_user_id)`: for a business account (the caller's business, `org.manage`) returns the same shape with five equal items: `business_name`, `business_logo`, `business_phone` (confirmed), `business_address` (main branch, with recipient), `organization_activities`. Other accounts are unchanged.
- UI reuses `CompletionBanner`; each missing item links to where it is filled under `/<type>/…`. Admin reads the same formula.

- [ ] Write pgTAP 492 asserting: a new e-mail business with a typed number has `business_phone` missing; after confirming it is gone and `percent` rises by 20; a mobile sign-up business starts without `business_phone` missing; personal and engineer results are unchanged.
- [ ] UI tests: the banner shows the database percentage, names "Confirm your mobile number", and is absent at 100.
- [ ] Implement; permission gate, `vitest run`, `tsc --noEmit`, `eslint .` → pass; commit.

### Task 9: Records

- [ ] Append to `docs/operations/AGENT_WORK_LOG.md`; update `RUNTIME_STATE.md` when a migration is applied. Commit.

## Left out, on purpose

- Hiding an unconfirmed `contact_phone` from other users (job work contacts).
- Member invitations (plan 4).
