# Business profile and addresses under each account's URL — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A business account opens its profile and its (branch) addresses at its own URL, and never sees the person's buyer address list outside checkout.

**Architecture:** One server helper decides the caller's account base (`/home` for a person, `/<type>` for a business owner). Each module gets thin `profile` and `addresses` route files over one shared implementation; the addresses page is the existing `BranchesCard`. No database change.

**Tech Stack:** Next.js App Router, TypeScript strict, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-19-one-login-one-account-design.md`

**Plan series:** 1A (this) · 1B checkout with a branch address (DB) · 6 data cleanup · 2 remove workspaces + one-business guard · 3 contractor/engineer at registration · 4 team by invitation · 5 custom roles.

## Global Constraints

- Type URLs: `/showroom`, `/supplier`, `/manufacturer`, `/importer`, `/contractor`, `/engineer`. Personal and Craftsman stay on `/home/…`.
- A business has one address list: `business_addresses`, one per branch. No new table or column.
- A caller with a Personal workspace (including an employee) keeps `/home` as their account base.
- `/home/addresses?from=checkout` keeps working for every account until plan 1B.
- Arabic RTL and both themes; semantic tokens only.
- Work on a new branch. The tree already holds uncommitted work (header menu, sidebar account section, `/home` frames, unrelated landing edits): commit the account work first, and leave the landing files and `docs/superpowers/*subscription*` out of it.

## Review Focus

- A business owner with no active branch: the addresses page shows the empty card, not an error. (Task 2)
- A member without `org.manage` / `branch.manage`: addresses are read-only. (Task 2)
- A supplier typing `/showroom/addresses`: sent to their own module, never shown another type's page. (Task 2)
- A business owner arriving from checkout: not redirected away from `/home/addresses?from=checkout`. (Task 5)
- An employee (Personal workspace + membership): the header menu still points at `/home/…`. (Tasks 1, 4)

---

### Task 1: Account base

**Files:**
- Create: `frontend/src/lib/workspace/account-base.ts`
- Test: `frontend/src/lib/workspace/account-base.test.ts`

**Interfaces:**
- Consumes: `moduleBase()` (`lib/workspace/module-base.ts`), `personalEntry` (`lib/workspace/model.ts`), `loadRequestWorkspaceContext()`.
- Produces: `accountBase(): Promise<Awaited<ReturnType<typeof moduleBase>>>` (server-only).

- [ ] **Step 1: Write the failing test** — mock `@/server/queries/request-workspace` to return `{ entries, active }`:

```ts
it("is /home for a person, even one who works in a showroom", async () => {
  state.entries = [{ kind: "personal" }, { kind: "business" }];
  state.active = { orgType: "showroom_dealer" };
  await expect(accountBase()).resolves.toBe("/home");
});
it("is the module of a business-only account", async () => {
  state.entries = [{ kind: "business" }];
  state.active = { orgType: "supplier" };
  await expect(accountBase()).resolves.toBe("/supplier");
});
```

- [ ] **Step 2:** `pnpm --filter frontend exec vitest run src/lib/workspace/account-base.test.ts` — FAIL (module missing).
- [ ] **Step 3:** Implement `accountBase`: `/home` when `personalEntry(entries)`, else `moduleBase()`.
- [ ] **Step 4:** Same command — PASS.
- [ ] **Step 5:** Commit `feat: derive the account base URL`.

### Task 2: Addresses page per account type

**Files:**
- Create: `frontend/src/features/organization/business-addresses-page.tsx`
- Create: `frontend/src/app/(workspace)/{showroom,supplier,manufacturer,importer,contractor,engineer}/addresses/page.tsx`
- Modify: `frontend/src/server/actions/business-addresses.ts` (the four `revalidatePath("/settings")` calls)
- Test: `frontend/src/features/organization/business-addresses-page.test.tsx`

**Interfaces:**
- Consumes: `getPageContext()`, `BranchesCard({ supabase, org, locale, canManageBranches })`, `moduleBase()`.
- Produces: default-export server component `BusinessAddressesPage()`; each route file is `export { default } from "@/features/organization/business-addresses-page";` plus `export const dynamic = "force-dynamic";`.

- [ ] **Step 1: Write the failing test** — mock `getPageContext` and `BranchesCard` (renders `String(canManageBranches)` and the branch count):

```tsx
it.each([[["org.manage"], "true"], [["branch.manage"], "true"], [["catalog.read"], "false"]])(
  "passes manage rights from %j", async (capabilities, expected) => { /* render page; expect card text to contain expected */ });
it("renders the card for a business with no branch", async () => { /* branches: [] → card present */ });
it("renders nothing without an active business", async () => { /* getPageContext → null → container empty */ });
```

- [ ] **Step 2:** Run it — FAIL.
- [ ] **Step 3:** Implement: title «العناوين» / "Addresses" (`PageHeader`), then `BranchesCard` with `canManageBranches = org.manage || branch.manage`. Add the six route files. In each action also call `revalidatePath(\`${await moduleBase()}/addresses\`)`. The other-type redirect is already done by `ModuleLayout` / the showroom layout; confirm the showroom layout lets `/showroom/addresses` take precedence over `showroom/[page]`.
- [ ] **Step 4:** Run the new test and `src/server/actions` tests — PASS.
- [ ] **Step 5:** Commit `feat: branch addresses at each account's URL`.

### Task 3: Profile page per account type

**Files:**
- Create: `frontend/src/app/(workspace)/showroom/profile/page.tsx`
- Create: `frontend/src/app/(workspace)/{supplier,manufacturer,importer,contractor,engineer}/profile/page.tsx`
- Test: `frontend/src/app/(workspace)/showroom/profile/page.test.tsx`

**Interfaces:**
- Consumes: `requireShowroomContext()`, `ShowroomSettings({ ctx, locale, section })`, `_shared/settings/page`.
- Produces: `/<type>/profile`.

- [ ] **Step 1: Failing test:** the showroom page renders `ShowroomSettings` with `section="business"` (mock it and assert the prop).
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Showroom: as above, locale resolved like `showroom/settings/page.tsx`. Other types: render the shared settings page (re-export, as their `settings/page.tsx` does).
- [ ] **Step 4:** Run — PASS. **Step 5:** Commit `feat: business profile URL per account type`.

### Task 4: Point every link at the account base

**Files:**
- Modify: `frontend/src/features/profile/account-section.ts`, `account-section.test.ts`
- Modify: `frontend/src/features/showroom-shell/showroom-sectioned-sidebar.tsx`, `frontend/src/components/layout/b2b-sectioned-sidebar.tsx`
- Modify: `frontend/src/features/profile/header-account-menu.tsx`, `header-account-menu.test.tsx`, `frontend/src/app/api/account/summary/route.ts`

**Interfaces:**
- Produces: `accountSection(ar: boolean, base = "/home"): SectionedSection` with items `${base}/profile`, `${base}/addresses`; summary JSON gains `base: string` (from `accountBase()`).
- Consumes: `useNavBase()` in the two business sidebars.

- [ ] **Step 1: Failing tests:**

```ts
expect(accountSection(true, "/supplier").items.map((i) => i.href)).toEqual(["/supplier/profile", "/supplier/addresses"]);
```
Header menu: `answer({ name: "Nile", avatarUrl: null, addresses: true, base: "/showroom" })` → hrefs contain `/showroom/profile` and `/showroom/addresses`, and not `/home/profile` or `/home/addresses`. With `base: "/home"` the existing assertion stays.
- [ ] **Step 2:** Run both — FAIL.
- [ ] **Step 3:** Implement. Personal, keys, installer and engineer `/home` sidebars keep the default base. The header menu falls back to `/home` until the summary arrives.
- [ ] **Step 4:** Run `src/features/profile src/features/showroom-shell src/components/layout` — PASS. **Step 5:** Commit `feat: account links follow the account type`.

### Task 5: `/home` account pages are not a business account's pages

**Files:**
- Modify: `frontend/src/app/home/(account)/addresses/page.tsx`, `page.test.tsx`
- Modify: `frontend/src/app/home/(account)/profile/page.tsx` (replace the business-account branch added on 2026-12-19)

**Interfaces:** Consumes `accountBase()`.

- [ ] **Step 1: Failing tests** in the addresses test (mock `accountBase`):

```ts
it("does not exist for a business account", async () => { base = "/showroom"; await expect(show({})).rejects.toThrow("NOT_FOUND"); });
it("keeps a business buyer coming from checkout", async () => { base = "/showroom"; await show({ from: "checkout" }); expect(back()).toHaveAttribute("href", "/market/checkout"); });
```
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** No redirects (owner, 2026-12-19): every link already opens the type URL (Task 4). Addresses: after the access checks, `notFound()` when the base is not `/home` and `from !== "checkout"`. Profile: `notFound()` for a business base, replacing the `personalEntry` / `consumer` condition.
- [ ] **Step 4:** Run `src/app/home` — PASS.
- [ ] **Step 5:** `pnpm --filter frontend typecheck && pnpm --filter frontend lint && pnpm --filter frontend test`; then open `/showroom/addresses`, `/showroom/profile`, `/home/addresses` as a showroom account on the dev server. Add the session to `docs/operations/AGENT_WORK_LOG.md`. Commit `feat: business accounts have no /home account pages`.
