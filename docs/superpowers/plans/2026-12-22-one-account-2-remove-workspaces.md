# One Account, Phase 2: Remove Workspaces Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (or superpowers:subagent-driven-development) to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A business account is the business. No context switcher, no "add another business", and the database refuses a second business for one login.

**Architecture:** One database guard on `memberships` plus a tightened creation rule. In the app, the Personal entry is dropped for an account that owns a business, in one pure function, so the existing "business-only" landing, account base and shells apply without new branches. The switchers are then deleted.

**Tech Stack:** Supabase migration + pgTAP (runs on CI only, no local Docker), Next.js App Router, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-19-one-login-one-account-design.md` (phase 2)

## Global Constraints

- «المستخدم إما يملك نشاطاً واحداً ولا ينضم لغيره، أو حساب شخصي/صنايعي ينضم لنشاط واحد على الأكثر» is enforced in the database, not only in the UI.
- «لا مساحات ولا مبدّل ولا «إضافة نشاط»».
- A member's account stays personal (or craftsman); they reach the business through a dashboard link with their role's permissions.
- A refused invitation says why.
- Creating the FIRST business stays possible for accounts that have none (about 30 business registrants; engineers and contractors until phase 3).
- Branch selection inside a business stays. A branch is not a workspace.
- Join requests, sales registration and referrals are phase 4. Do not touch them beyond what the guard does.
- Account type is read with `app.effective_persona` / `app.user_account_type`, never `users.primary_account_type` alone.
- Arabic and English copy for every new string.

## Decisions made in this plan (correct me if wrong)

1. "Has a business" = a membership in status `active` or `suspended`, in an organization that is not deleted and not `archived` (an abandoned application).
2. A pending `invited` row does not count. Otherwise a stranger could invite someone and block them from creating their own business. The refusal happens at acceptance, with the reason.
3. An owner no longer has a Personal home. `/home` sends them to their business home. Their other account pages under `/home/*` stay reachable inside the business frame, as today for business-only accounts.
4. Existing rows that break the rule are not changed by the migration. Production has none. With the switcher gone, such an account reaches one business only.

## Review Focus

1. An engineer or contractor who already owns a business and has a professional profile: they lose the Personal home. `/engineer/profile` and saved items must still open (test in Task 2).
2. Someone whose application was abandoned (`archived`) must be able to create a new business (test in Task 1).
3. A member removed by the owner (`revoked`) must be able to join or create another (test in Task 1).
4. Two invitations accepted at the same moment: exactly one succeeds (advisory lock in Task 1; concurrency is not covered by pgTAP, so review the lock).
5. A stale `aladdin-org` cookie naming a business the person no longer belongs to must still resolve (covered by existing model tests; keep them).

---

### Task 1: Database guard and creation rule

**Files:**
- Create: `supabase/migrations/20261223090001_one_business_per_account.sql`
- Create: `supabase/tests/494_one_business_per_account_test.sql`
- Modify (only where CI fails): existing fixtures in `supabase/tests/*.sql` and `supabase/seed*.sql` that give one user two businesses

**Interfaces:**
- Produces: `app.account_business_id(p_uid uuid) returns uuid` (null when none); trigger `enforce_one_business` on `public.memberships`; error message `one_business_per_account`, errcode `23514`.

- [ ] **Step 1: Write the failing pgTAP test**, one assertion per line below (follow the fixture style of `supabase/tests/65_business_creation_entitlement_test.sql`):
  - owner of an approved showroom: `app.can_create_or_complete_business` is false
  - owner: `app.may_apply_for_organization` is false
  - active member of a business: both are false
  - owner inserted as `active` member of a second organization throws `23514` / `one_business_per_account`
  - a second `invited` row is accepted; updating it to `active` throws
  - after the first membership is `revoked`, joining another succeeds
  - after the only organization is `archived`, a new one succeeds
  - first-business registrant (track `business`, no membership): `can_create_or_complete_business` is true
  - engineer with no business: true
- [ ] **Step 2: Push and confirm CI `supabase-rls` fails** on the new file only. Expected: `app.account_business_id` does not exist.
- [ ] **Step 3: Write the migration.**
  - `app.account_business_id` applies decision 1.
  - Trigger `before insert or update of status, user_id, organization_id`; acts only when `new.status in ('active','suspended')`; takes `pg_advisory_xact_lock(hashtextextended('one-business:' || new.user_id::text, 0))` before looking.
  - `app.may_apply_for_organization`: `p_uid is not null and app.account_business_id(p_uid) is null`.
  - `app.can_create_or_complete_business`: start from the definition in `20261015090028`, require `app.account_business_id(p_uid) is null` for every path, and delete the "active OWNER of an approved organization" branch.
  - Revoke execute on new functions from `public, anon, authenticated`.
- [ ] **Step 4: Run CI.** Expected: the new file passes. For every other failure, decide per test: a fixture that needs two businesses gets a second user; a test that asserts "owner may add a second business" is inverted. Never weaken the guard.
- [ ] **Step 5: Read-only check on Acceptance** (`nxossqhdfltcqdwvbewi`): count users with two or more qualifying memberships. Report the number to the owner; change nothing.
- [ ] **Step 6: Commit** `feat(db): one business per account`.

### Task 2: A business account has no Personal workspace

**Files:**
- Modify: `frontend/src/lib/workspace/model.ts`, `frontend/src/server/queries/workspace.ts`, `frontend/src/app/home/page.tsx`
- Test: `frontend/src/lib/workspace/model.test.ts`, `frontend/src/app/home/layout.test.tsx`

**Interfaces:**
- Produces: `oneAccountEntries(entries: WorkspaceEntry[]): WorkspaceEntry[]`. When any business entry has `relationship === "owner"`, return that business only. Otherwise return the Personal entry (if present) and at most one business, `approvedFirst`.

- [ ] **Step 1: Write failing tests:**
  - owner with personal + business returns `[business]`
  - member with personal + business returns both
  - personal only is unchanged
  - two businesses return one, the approved one
  - for an owner, `accountBaseFor(oneAccountEntries(e), "/engineer")` is `"/engineer"`
  - `/home` for an owner redirects to `businessHomeFor(orgType)`
- [ ] **Step 2: Run** `pnpm vitest run src/lib/workspace src/app/home`. Expected: FAIL, `oneAccountEntries` is not exported.
- [ ] **Step 3: Implement** and apply it inside `loadWorkspaces` before `resolveWorkContext`. In `home/page.tsx`, redirect when there is no Personal entry and there is a business.
- [ ] **Step 4: Run** the same command. Expected: PASS. Then `pnpm vitest run`; update tests that assumed an owner has both.
- [ ] **Step 5: Commit** `feat: a business account is the business`.

### Task 3: Remove the switchers; a member gets a dashboard link

**Files:**
- Delete: `components/layout/workspace-switcher.tsx`, `components/layout/workplace-switcher.tsx`, `features/showroom-shell/workspace-action.ts` and its test
- Modify: `components/layout/workspace-shell.tsx`, `app/home/layout.tsx`, `features/showroom-shell/workspace-menu.tsx`, `features/showroom-shell/frame.tsx`, `server/actions/context.ts` (delete `selectWorkspace`, `selectOrganization` if unused), `lib/workspace/entitlements.ts` (delete `showsGenericWorkspaceSwitcher`), message files
- Test: `workspace-shell.test.tsx`, `workspace-menu.test.tsx`, `home/layout.test.tsx` (all under `frontend/src/`)

**Interfaces:**
- Produces: `BusinessNameCrumb({ name }: { name: string })`, a plain label (`data-testid="business-name"`); `MemberDashboardLink({ href, name })` (`data-testid="member-dashboard-link"`); copy `workspace.dashboardLink` = «لوحة {name}» / "{name} dashboard", `workspace.backToAccount` = «حسابي» / "My account".

- [ ] **Step 1: Write failing tests:**
  - owner's shell shows the business name and no `workspace-switcher` / `workplace-switcher`
  - member on `/home` sees `member-dashboard-link` pointing at `businessHomeFor(orgType)`
  - member inside the business shell sees a `/home` link labelled `workspace.backToAccount`
  - showroom menu keeps branch choice, and has no Personal row, business rows or "add business"
  - showroom menu shows the applications link only when the business is not approved
- [ ] **Step 2: Run** those three files. Expected: FAIL.
- [ ] **Step 3: Implement.** A one-branch business with no applications link renders the name with no menu.
- [ ] **Step 4: Run** `pnpm typecheck && pnpm lint && pnpm vitest run`. Expected: all pass.
- [ ] **Step 5: Commit** `feat: remove the workspace switchers`.

### Task 4: Remove "add business"

**Files:**
- Delete: `frontend/src/app/(workspace)/showroom/add-business/`
- Modify: `lib/workspace/entitlements.ts`, `lib/nav/personal-modules.ts`, `features/home/professional-home.tsx`, `features/organization/application-center.tsx`, message files
- Test: `entitlements.test.ts`, `application-center.test.tsx`, `personal-nav.test.tsx`

**Interfaces:**
- Consumes: the entries from Task 2.
- Produces: `canCreateBusiness` returns false when any business entry exists.

- [ ] **Step 1: Write failing tests:** owner → false; member → false; engineer with no business → true; application center shows no "new" link to someone with a business.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Rename the remaining first-business copy from «إضافة نشاط» to «أنشئ نشاطك» / "Create your business". `/business/new` stays.
- [ ] **Step 4: Run** `pnpm vitest run`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: one business, no "add business"`.

### Task 4b: One verification page (owner approved 2026-12-22)

`/business/applications` goes away. Admin approval of the account (`verification_type = 'organization'`) and the Verified badge (`'business'`) live on one page, `/<type>/verification`.

**Files:**
- Modify: `app/(workspace)/showroom/verification/page.tsx`, `features/showroom-shell/navigation.ts` (add `verification` to `PENDING_ALLOWED_IDS`), `features/organization/application-center.tsx`, `features/showroom-shell/pending-banner.tsx`, `server/actions/organization-application.ts`, `server/actions/business-onboarding.ts`, `features/home/no-personal-workspace.tsx`, `app/(workspace)/showroom/[page]/page.tsx`
- Create: `app/(workspace)/{supplier,manufacturer,importer,contractor,engineer}/verification/page.tsx` (those modules have none today), each with a navigation entry
- Replace: `app/business/applications/page.tsx` with a redirect
- Test: `application-center.test.tsx`, `navigation.test.ts`, the pending banner test

**Interfaces:**
- Produces: `ApplicationStatusSection({ row, coOwners })`, the one organization's approval status, submit/resubmit, names, abandon and co-owner blocks. It is the first block of the verification page; the showroom page keeps its Verified badge block below it.

- [ ] **Step 1: Write failing tests:** a pending owner's navigation includes `verification`; the section shows status, submit and abandon for a pending row and no "new application" link; the pending banner points at `/<type>/verification`; `/business/applications` redirects there, and to `/business/new` when the account has no business.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** An account whose only application is abandoned has no business, so its retry path is `/business/new`. Remove «تبديل نشاطك التجاري» from the "page not available" copy.
- [ ] **Step 4: Run** `pnpm typecheck && pnpm lint && pnpm vitest run`. Expected: all pass.
- [ ] **Step 5: Commit** `feat: one verification page per business account`.

### Task 4c: An approved seller skips the approval page (owner approved 2026-12-22)

**Files:**
- Modify: `frontend/src/app/(workspace)/showroom/marketplace/page.tsx`
- Test: `frontend/src/app/(workspace)/showroom/marketplace/page.test.tsx` (create if absent)

- [ ] **Step 1: Write failing tests:** seller status `approved` redirects to `/showroom/marketplace/products`; every other status still renders the request page.
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement** the redirect. The admin's approval message is no longer shown (accepted by the owner).
- [ ] **Step 4: Run** `pnpm vitest run "src/app/(workspace)/showroom/marketplace"`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: an approved seller opens the marketplace products`.

### Task 5: The refused invitation says why

**Files:**
- Modify: `frontend/src/server/actions/invitations.ts`, `frontend/src/features/auth/invite-panel.tsx` (only if it lists codes), message files
- Test: `frontend/src/server/actions/invitations.test.ts`

**Interfaces:**
- Consumes: `one_business_per_account` from Task 1.
- Produces: code `invite.error.hasBusiness` = «هذا الحساب مرتبط بنشاط بالفعل. اقبل الدعوة بحساب برقم أو بريد مختلف.» / "This account already belongs to a business. Accept the invitation with a different number or email."

- [ ] **Step 1: Write the failing test:** the RPC error message `one_business_per_account` yields `{ ok: false, code: "invite.error.hasBusiness" }`.
- [ ] **Step 2: Run it.** Expected: FAIL with `invite.error.generic`.
- [ ] **Step 3: Add the mapping and copy.**
- [ ] **Step 4: Run it.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: say why an invitation is refused`.

### Task 6: End-to-end specs, docs, PR

**Files:**
- Modify: `frontend/e2e/{account-workspace-model,hana-foundation-completion,installer-dashboard,personal-sales-readiness,supply-side-mvp}.spec.ts`, `frontend/e2e/audit/{m2,sweep}.spec.ts`, `frontend/e2e/regression/b-product-form-workspaces.spec.ts`
- Modify: `CLAUDE.md`, `docs/product/PRODUCT_DIRECTION_GUIDE.md`, `docs/architecture/ARCHITECTURE_GUIDE.md`, `docs/operations/AGENT_WORK_LOG.md`, `docs/operations/RUNTIME_STATE.md`

- [ ] **Step 1: Update specs** that click a switcher or "add business".
- [ ] **Step 2: Update docs.** RUNTIME_STATE also records the `0b86e769` promotion (fix #515) and the 2026-12-22 deletion of the demo account `yasser-engineer`.
- [ ] **Step 3: Open the PR and read CI.** Expected: all required checks pass.
- [ ] **Step 4: Commit** `docs: one account phase 2`.

## After merge (not part of this PR)

Applying the migration needs its own reviewed Production plan in `scripts/hosted-db/` with a fresh pinned backup, as for `prod-one-account`. The owner runs the apply and the frontend promotion.
