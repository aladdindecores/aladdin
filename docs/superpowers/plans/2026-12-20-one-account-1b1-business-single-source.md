# One Account 1B-1: Business Name, Number and Profile From One Source — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A business account has one name, one contact number, one email and one picture, stored in the business record, asked once, and edited on one page (`/<type>/profile`) that looks like the personal profile.

**Architecture:** The business record (`organizations`) stays where it is; no data moves. One server loader, `loadBusinessAccount()`, is the only way account surfaces (profile page, header menu, top bar) read business identity. One additive migration adds the missing name write path and lets the business number answer the "every account gives a phone" rule.

**Tech Stack:** Next.js App Router, TypeScript strict, Vitest + Testing Library, Supabase migrations + pgTAP (CI only).

**Spec:** `docs/superpowers/specs/2026-12-20-one-account-1b-profile-addresses-checkout-design.md`

## Global Constraints

- Read `AGENTS.md`, `frontend/AGENTS.md`, and `supabase/AGENTS.md` before touching those folders.
- "Business account" here means: the viewer's active organization context has the `org.manage` capability. Everyone else keeps today's pages.
- No business data is written to `profiles`; the business number is never written to `profiles.phone_e164` (that column is a sign-in identifier: `resolveSignInEmail` in `frontend/src/lib/supabase/admin-server.ts`).
- Mobile numbers only; no landlines.
- One field, one editor: nothing editable on `/<type>/profile` stays editable in Settings.
- Business profile has no birthday, gender or nationality.
- A business has two names, Arabic (`name_ar`) and English (`name_en`). What is typed in one field at sign-up or onboarding is stored in the language it is written in (any Arabic letter means Arabic); the other stays empty until the owner writes it. `organizations.name` stays the fallback shown when a language is empty.
- A verified business name changes only through `organization_identity_change_request`.
- The internal phone-login alias email is never shown or copied (`userFacingEmail`).
- English and Arabic copy for every new string; components RTL-safe; light and dark.
- Migrations are additive. No local Docker: database tests run on CI (`supabase-rls.yml`).
- From `frontend/`, pnpm is not on PATH here: `.\node_modules\.bin\vitest.cmd run <path>`, `tsc.cmd --noEmit`, `eslint.cmd`.
- Never stage the user's uncommitted files (landing, marketplace CSS, `app/page*`, subscription-plan docs). Add by explicit path.

## Review Focus

1. A member without `org.manage` opens `/supplier/profile` → the old page, never a business editor (Task 5, Task 6).
2. A verified business tries to rename → the field is read-only and points to the review request; no direct write (Task 1, Task 6).
3. A phone-registered business → the internal alias email appears nowhere and is not stored as contact email (Task 4, Task 5).
4. Changing the number on the profile → WhatsApp number, email and the three visibility flags stay as they were (Task 6).
5. A half-finished onboarding draft is resumed → what the person typed wins over the sign-up prefill (Task 4).

---

### Task 1: Database — rename a business, and count the business number

**Files:**
- Create: `supabase/migrations/20261220090001_one_account_business_single_source.sql`
- Create: `supabase/tests/487_business_single_source_test.sql`
- Modify: `frontend/src/types/database.types.ts` (hand-add `organization_name_set`)

**Interfaces:**
- Produces: `public.organization_name_set(p_org_id uuid, p_name_ar text, p_name_en text) returns void`; a trigger that files `name` under its language; `public.my_account_basics()` whose `phone` falls back to the owned business's `contact_phone`.

- [ ] **Step 1: Write the pgTAP test.** Use the fixture style of `supabase/tests/54_org_branch_i18n_write_paths_test.sql`. Cases:
  - a new org named `'Nile Showroom'` → `name_en` set, `name_ar IS NULL`; named `'معرض النيل'` → the reverse; a name-only update moves the language column that mirrored the old name;
  - owner of a `pending_verification` org calls `organization_name_set(org, 'معرض النيل', 'Nile Showroom')` → both stored, `name` keeps the language it was in; `(org, 'معرض النيل', '')` → `name_en IS NULL`, `name` = the Arabic one;
  - both empty, or a one-letter name → `throws_ok` `22023`;
  - a member without `org.manage`, and a user of another org → `throws_ok` `42501`;
  - `status = 'active'` org → `throws_ok` `22023` (hint `identity_change_requires_review`), name unchanged;
  - `anon` cannot execute;
  - owner with `profiles.phone_e164 IS NULL` and org `contact_phone = '+201012345678'` → `my_account_basics()->>'phone' = '+201012345678'`; with a profile phone set, the profile phone is returned.
- [ ] **Step 2: Write the migration.** `organization_name_set`: `security definer`, `set search_path = ''`, same guards and hint as `organization_update_i18n` (`20261015090033_...sql:454`); trims, empty → null, at least one of the two, each 2..120; `name` = the value in the old `name`'s language, else the other; audit action `organization.name_changed` added to `ck_audit_action_known` with the `do $$` pattern in `20261020090001_...sql`, section 1. `revoke ... from public, anon; grant execute ... to authenticated`. Replace `my_account_basics` from its latest body (`20261029090002_...sql`), changing only the `phone` expression to `coalesce(p.phone_e164, <contact_phone of the oldest organization the caller owns via org.manage>)` and its comment.
  The trigger (`before insert or update of name` on `organizations`): on insert with both language columns null, copy `name` into the column of its script; on a `name` change, a column the writer did not touch and that equalled the old `name` is cleared and the new `name` goes into its script's column.
- [ ] **Step 3: Add the function type** beside `organization_update_i18n` in `database.types.ts`; run `tsc.cmd --noEmit`. Expected: no errors.
- [ ] **Step 4: Commit** `feat(db): rename an unverified business; business number counts as the account phone`. The pgTAP run happens on CI after push; record it as pending until then.

### Task 2: Business numbers are mobile numbers

**Files:**
- Modify: `frontend/src/lib/onboarding/business-details.ts` (`validBusinessPhone`)
- Modify: `frontend/src/server/actions/contacts.ts` (`saveOrganizationContactAction`)
- Modify: `frontend/src/lib/i18n/messages/{en,ar}` (`onboarding.error.mobileRequired`: "Enter a mobile number" / "اكتب رقم موبايل")
- Test: `frontend/src/lib/onboarding/business-details.test.ts`

**Interfaces:**
- Produces: `validBusinessPhone(value)` is true only for libphonenumber `MOBILE` or `FIXED_LINE_OR_MOBILE`.

- [ ] **Step 1: Failing test**

```ts
expect(validBusinessPhone("+201012345678")).toBe(true);
expect(validBusinessPhone("+20225555555")).toBe(false); // Cairo landline
expect(validBusinessPhone(null)).toBe(false);
```

- [ ] **Step 2:** Run it. Expected: FAIL on the landline line.
- [ ] **Step 3:** Add the `getType()` check. In the contacts action, reject a `phone` that fails `validBusinessPhone` with `onboarding.error.mobileRequired` (WhatsApp field unchanged). Use the same code in `business-onboarding.ts` where it now says `showroomPhoneRequired` for an invalid number.
- [ ] **Step 4:** Run the test plus `server/actions` tests. Expected: PASS (update any fixture that used a landline).
- [ ] **Step 5: Commit** `feat: a business number is a mobile number`.

### Task 3: Sign-up asks for the business name

**Files:**
- Modify: `frontend/src/features/auth/password-preview/sign-up-form.tsx` (label and placeholder of `displayName`)
- Modify: messages `authPasswordPreview.businessNameLabel` ("Business name" / "اسم النشاط")
- Test: the sign-up form's existing test file

**Interfaces:**
- Consumes: `businessOrgTypeFromAccountType(accountType)` from `lib/onboarding/account-types.ts`.

- [ ] **Step 1: Failing test:** render, choose account type `showroom_dealer` → the input named `displayName` has the accessible name "Business name"; choose `end_consumer` → the full-name label again. Also with `initialAccountType="supplier"` (locked type) → "Business name".
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Switch label/placeholder on `businessOrgTypeFromAccountType(values.accountType) !== null`. The field name and validation stay as they are.
- [ ] **Step 4:** Run. Expected: PASS. **Step 5: Commit** `feat(auth): a business signs up with its business name`.

### Task 4: Onboarding shows what sign-up already gave, and asks the number once

**Files:**
- Create: `frontend/src/lib/onboarding/business-prefill.ts` + `.test.ts`
- Modify: `frontend/src/app/onboarding/business/page.tsx`
- Modify: `frontend/src/features/onboarding/business-flow.tsx` (+ its test)
- Modify: `frontend/src/server/actions/business-onboarding.ts`, `frontend/src/server/actions/account-basics.ts` (`saveBusinessBasicsStep`)

**Interfaces:**
- Produces: `prefillBusinessAnswers(answers: BusinessAnswers, account: { displayName: string | null; verifiedPhone: string | null; email: string | null }): BusinessAnswers`; `saveBusinessBasicsStep({ specialties })`.

- [ ] **Step 1: Failing tests for the pure function**

```ts
const empty = { displayName: null, contactPhone: null, contactEmail: null } as BusinessAnswers;
const account = { displayName: "AH Showroom", verifiedPhone: "+201012345678", email: "a@b.test" };
expect(prefillBusinessAnswers(empty, account)).toMatchObject({ displayName: "AH Showroom", contactPhone: "+201012345678", contactEmail: "a@b.test" });
// a resumed draft wins
expect(prefillBusinessAnswers({ ...empty, displayName: "Typed" }, account).displayName).toBe("Typed");
// phone-registered: no alias email, nothing invented
expect(prefillBusinessAnswers(empty, { ...account, email: null }).contactEmail).toBeNull();
```

- [ ] **Step 2: Failing flow tests:** for a `supplier` preset the identity step shows the business-number field; Next stays disabled while it is empty; no owner-phone field on the basics step.
- [ ] **Step 3: Failing action tests:** `submitBusiness` for a `supplier` with no `contactPhone` → `onboarding.error.mobileRequired`; `saveBusiness` never calls `profile_set_phone`.
- [ ] **Step 4:** Run all three. Expected: FAIL.
- [ ] **Step 5: Implement.**
  - `page.tsx`: when `mandatory.required`, pass `prefillBusinessAnswers(...)`; `verifiedPhone` only when `profiles.phone_verified_at` is set; `email` is `userFacingEmail(user.email)`.
  - `business-flow.tsx`: the contact section (phone, email) renders for every type and the phone is required for every type; social links stay showroom-only. When the email came from the account, the email input is read-only. Under the business name, hint: "This is the name customers see" / "ده الاسم اللي هيظهر للعملاء".
  - Basics step: specialties only. `loadOwnerBasics` returns `null` when no specialties are missing; `saveBusinessBasicsStep` no longer reads or requires a phone.
  - `submitBusiness`: require `validBusinessPhone` for every org type.
- [ ] **Step 6:** Run. Expected: PASS. **Step 7: Commit** `feat(onboarding): the business name and number are asked once`.

### Task 5: One loader for the business account

**Files:**
- Create: `frontend/src/server/queries/business-account.ts` + `.test.ts`

**Interfaces:**
- Produces:

```ts
export type BusinessAccount = {
  orgId: string;
  name: string; nameAr: string | null; nameEn: string | null; // both null in the row: `name` fills the field of its language
  logoUrl: string | null;
  contactPhone: string | null;
  phoneVerified: boolean;       // contactPhone equals the owner's verified profile phone
  email: string | null;         // account email, else the business contact email
  emailIsAccount: boolean;
  nameLocked: boolean;          // loadIdentityState(orgId).locked
  contact: { whatsapp: string | null; showPhone: boolean; showWhatsapp: boolean; showEmail: boolean };
};
export const loadBusinessAccount: () => Promise<BusinessAccount | null>; // react cache()
```

Sources: `loadRequestWorkspaceContext().active`, the `organizations` row, `getOwnOrganizationContact`, `loadOrganizationImageUrl`, `loadIdentityState`, `getCurrentUser`.

- [ ] **Step 1: Failing tests:** no active org → `null`; active org without `org.manage` → `null`; owner → the fields above; contact phone equal to a verified profile phone → `phoneVerified true`, different number → `false`; alias auth email and no contact email → `email null`, `emailIsAccount false`.
- [ ] **Step 2:** Run. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement. **Step 4:** Run. Expected: PASS. **Step 5: Commit** `feat: one reader for the business account`.

### Task 6: `/<type>/profile` is the profile page

**Files:**
- Create: `frontend/src/features/profile/business-profile.tsx` + `.test.tsx`
- Create: `frontend/src/server/actions/business-profile.ts` + `.test.ts`
- Create: `frontend/src/app/(workspace)/_shared/profile/page.tsx`
- Modify: `frontend/src/app/(workspace)/{showroom,supplier,manufacturer,importer,contractor,engineer}/profile/page.tsx` and `showroom/profile.page.test.tsx`

**Interfaces:**
- Consumes: `loadBusinessAccount()`, `organization_name_set`, `organization_contact_set`, `validBusinessPhone`.
- Produces: `<BusinessProfile account={BusinessAccount} settingsHref={string} />`; `saveBusinessNameAction(names: { ar: string; en: string })`, `saveBusinessPhoneAction(e164: string)`, `saveBusinessEmailAction(email: string)`, each `Promise<{ ok: boolean; code?: string }>`. The org id and the untouched contact values come from `loadBusinessAccount()` on the server, never from the client.

- [ ] **Step 1: Failing action tests:** `saveBusinessPhoneAction("+201012345678")` calls `organization_contact_set` with the new phone and the loader's existing `whatsapp`, `email`, `showPhone`, `showWhatsapp`, `showEmail` unchanged; a landline → `onboarding.error.mobileRequired`, no RPC; loader `null` → `ok: false`, no RPC; `saveBusinessNameAction({ ar: "", en: "New Name" })` calls `organization_name_set` with an empty Arabic name; both empty → no RPC; with `nameLocked` → no RPC.
- [ ] **Step 2: Failing component tests:** has two name inputs, "Business name (Arabic)" / "اسم النشاط بالعربي" (RTL) and "Business name (English)" / "اسم النشاط بالإنجليزي" (LTR), each filled only if stored; shows cards "Contact information" and "Personal information" equivalents ("Business information" / "بيانات النشاط"), name, logo, number, email; no birthday, gender or nationality; unverified number shows "Not confirmed" / "غير مؤكد", verified shows "Confirmed" / "مؤكد"; `nameLocked` → both name inputs read-only with a link to `settingsHref`; account email read-only; only the changed field's action is called on Update.
- [ ] **Step 3: Failing page tests:** owner on `/showroom/profile` → business profile; non-owner → the previous content (showroom: settings `business` section; others: shared settings); `/showroom/profile` for a supplier still redirects to `/supplier/profile`.
- [ ] **Step 4:** Run. Expected: FAIL.
- [ ] **Step 5: Implement.** Copy the layout classes of `features/profile/consumer-profile.tsx` (title, two `Card`s, one Update button, per-field errors); the logo is `OrganizationImageField layout="avatar"`; the number edits through a dialog like `PhoneChangeDialog`.
- [ ] **Step 6:** Run. Expected: PASS. **Step 7: Commit** `feat: a business account has a profile page like any account`.

### Task 7: The header and top bar show the business

**Files:**
- Modify: `frontend/src/app/api/account/summary/route.ts` (+ test)
- Modify: `frontend/src/features/profile/header-account-menu.tsx` (+ test)
- Modify: `frontend/src/features/showroom-shell/frame.tsx:61`

**Interfaces:**
- Consumes: `loadBusinessAccount()`.
- Produces: summary JSON gains `business: boolean`; for a business `name` is the business name resolved by the locale cookie (`resolveBilingualText`) and `avatarUrl` is the logo.

- [ ] **Step 1: Failing tests:** summary for an owner returns the business name and logo, `business: true`; for a personal account unchanged, `business: false`. Menu with `business: true` and name "AH Showroom" greets "Hi, AH Showroom" (whole name, no first-word cut). Top bar shows the business name.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run. Expected: PASS.
- [ ] **Step 5: Commit** `feat: a business account is greeted by its business name`.

### Task 8: Settings stops editing the same data

**Files:**
- Modify: `frontend/src/features/showroom-shell/settings/settings.tsx`
- Modify: `frontend/src/app/(workspace)/_shared/settings/page.tsx`
- Modify: `frontend/src/features/organization/organization-contact-card.tsx` (+ test)

**Interfaces:**
- Consumes: the profile route from Task 6.

- [ ] **Step 1: Failing tests:** contact card has no phone or email input, shows both as read-only text with a link "Edit on your profile" / "عدّلها من الملف الشخصي", and on save submits the stored `phone` and `email` unchanged with the edited WhatsApp/visibility; neither settings page renders `OrganizationIdentityDialog`, the logo uploader, or, for a business account (`org.manage`), the person's `IdentityCard` (personal name, photo, phone); a member without `org.manage` still sees it (cover, description, legal name, links, activities, verification and the identity change panel stay).
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement; delete `organization-identity-dialog.tsx` and `updateOrganizationI18nAction` only if `Grep` finds no other user. **Step 4:** Run. Expected: PASS.
- [ ] **Step 5: Commit** `refactor(settings): a business edits its name, number, email and picture on the profile only`.

---

### Finish

- [ ] Full suite, `tsc.cmd --noEmit`, `eslint.cmd` from `frontend/`. Expected: all pass, no lint errors. (`own-products-ui.test.tsx` upload tests are intermittently flaky; rerun that file alone before blaming a change.)
- [ ] Browser check on the local showroom test account: `/showroom/profile`, header greeting, Settings.
- [ ] Append the session entry to `docs/operations/AGENT_WORK_LOG.md`; commit.

## Deliberately left for 1B-2

- Confirming a number that is not the sign-in number (business contact number typed by an email or Google account, order recipient), and then not using an unconfirmed one publicly. In 1B-1 it is only labelled "Not confirmed"; hiding it now would hide numbers nobody can yet confirm.
- Checkout and addresses (including the `/home/profile` link in checkout, which stays a 404 for a business until then).

## Where this plan reads the spec differently

- `organizations.name` remains as the fallback beside `name_ar`/`name_en` (owner decision 2026-12-20: both names are kept).
- The business number is now required for every business type, not only showrooms, because it replaces the owner-phone question.
- `organizations.contact_phone` does not move, so its existing readers (admin, verification, public pages) need no change.
