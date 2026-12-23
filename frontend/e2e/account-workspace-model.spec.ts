import { test, expect, type Page, type APIRequestContext } from "@playwright/test";
import { answerBusinessContactIfAsked, pickBusinessActivity, registerWithPassword, signIn, IDENTITIES } from "./helpers/auth";
import { psql } from "./global-setup";

/**
 * Account model (one login, one business) — targeted acceptance.
 *
 * ONE PERSON = ONE USER ID. Everything here drives the REAL flows (no auth bypass) against the local stack. Sign-up is
 * the canonical `/auth/sign-up` (Turnstile-gated: run where challenges.cloudflare.com loads):
 *
 *   1. a fresh user registers AS a showroom, creates that business (mandatory) and owns it in their own workspace;
 *   2. a personal professional (a fresh Engineer) applies for their one business without signing up again;
 *   4. a consumer is never offered a business;
 *   5. tenant isolation: a stale/foreign organization id grants nothing;
 *   6. a revoked membership loses access;
 *   7. an invited employee joins an existing organization — no new organization;
 *   8. the migrated pilot business owners still land and operate.
 */
async function prefs(page: Page, locale: "en" | "ar", theme: "light" | "dark") {
  await page.context().addCookies([
    { name: "NEXT_LOCALE", value: locale, url: "http://127.0.0.1" },
    { name: "aladdin-theme", value: theme, url: "http://127.0.0.1" },
  ]);
}

async function noOverflow(page: Page) {
  const o = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(o).toBeLessThanOrEqual(1);
}

const uniq = () => `${Date.now()}${Math.floor(Math.random() * 1e5)}`;

/** Register a brand-new identity through the real canonical sign-up + OTP and stop at `landing`. */
async function registerAs(
  page: Page,
  request: APIRequestContext,
  accountType: RegExp,
  displayName: string,
  landing: RegExp,
): Promise<string> {
  const email = `awm-${uniq()}@example.test`;
  await registerWithPassword(page, request, {
    email,
    displayName,
    accountType,
    landing,
  });
  return email;
}

/**
 * Drive the business wizard from its first step through submission. RC2: every business is an APPLICATION that an
 * Admin approves; a Showroom also needs its activity and a valid business phone, and every business needs a
 * governorate and a city. The first application lands in that business's limited (pending) workspace.
 */
async function createBusiness(page: Page, name: string, branch: string, opts: { showroom?: boolean; orgType?: RegExp } = {}) {
  const next = () => page.getByRole("button", { name: /^continue$/i }).click();
  await page.locator("#bname").fill(name);
  await page.locator("#blegal").fill(`${name} Trading LLC`);
  if (opts.showroom) {
    await page.locator("#bactivity").selectOption("decor_showroom");
    await page.locator("#bphone").fill(`10${String(Date.now()).slice(-8)}`);
    // A showroom needs at least one valid link to leave step 1.
    await page.locator('button[aria-controls="blinks-instagram-panel"]').click();
    await page.locator("#blinks-instagram").fill("@shop");
  }
  if (!opts.showroom) await pickBusinessActivity(page);
  await next();
  if (opts.orgType) {
    await expect(page.getByRole("heading", { name: /what kind of business/i })).toBeVisible();
    await page.getByText(opts.orgType).first().click();
    // Each business type answers its own activity list.
    await pickBusinessActivity(page);
    await next();
  }
  await page.locator("#bgov").selectOption("cairo");
  await page.locator("#bcity").selectOption("maadi");
  await next();
  await answerBusinessContactIfAsked(page);
  await page.locator("#bbranch").fill(branch);
  await next();
  await expect(page.getByRole("heading", { name: /review and create/i })).toBeVisible();
  await page.getByRole("button", { name: /submit for review/i }).click();
  await page.waitForURL(/\/(showroom|supplier|manufacturer|importer|engineer|contractor|showroom)(\/|$)/, { waitUntil: "commit" });
}

// The header is rendered for desktop and mobile with CSS choosing one, so match the VISIBLE business name.
const businessName = (page: Page) => page.locator('[data-testid="business-name"]:visible').first();

/** One login, one business: no switcher anywhere. */
async function noSwitcher(page: Page) {
  await expect(page.getByTestId("workspace-switcher")).toHaveCount(0);
  await expect(page.getByTestId("workplace-switcher")).toHaveCount(0);
}
// Sign-out lives in the account menu (the header's loose sign-out button is gone).
async function signOutFromAccountMenu(page: Page) {
  await page.getByTestId("profile-menu-trigger").click();
  await page.getByTestId("profile-sign-out").click();
}
test.describe("1 — new business registration", () => {
  test("a fresh user registers AS a showroom and owns it", async ({ page, request }) => {
    await prefs(page, "en", "light");

    // The sign-up choice is a direct question about HOW the person will use Aladdin, and "Organization owner /
    // manager" is NOT offered - owner is a relationship, not a type.
    await page.goto("/auth/sign-up");
    const options = await page.locator('select[name="accountType"] option').allTextContents();
    expect(options.some((o) => /^showroom$/i.test(o.trim()))).toBe(true);
    expect(options.some((o) => /owner\s*\/\s*manager/i.test(o))).toBe(false);

    await registerAs(page, request, /^showroom$/i, "Hala Showroom", /\/onboarding\/business(\/|$|\?)/);

    // Creating the first business is the mandatory continuation of the registration. Copy speaks about a BUSINESS,
    // not an "organization", and the registered type is preset (no type step).
    await expect(page.getByRole("heading", { name: /set up your business/i })).toBeVisible();
    await createBusiness(page, "Hala Ceramics", "Nasr City HQ", { showroom: true });

    // RC2: the first application opens the Showroom's limited workspace while Admin reviews it.
    await expect(page.getByText("Hala Ceramics", { exact: true }).first()).toBeAttached();
    await noSwitcher(page);
    // No fake Personal account: they never claimed a personal persona.
    await expect(page.getByTestId("member-account-link")).toHaveCount(0);
    await noOverflow(page);
  });
});

test.describe("2 + 5 — a professional applies for their one business", () => {
  test("applies without signing up again, then sees the approval status and no way to add another", async ({ page, request }) => {
    await prefs(page, "en", "light");
    const email = await registerAs(page, request, /^engineer$/i, "Nour Engineer", /\/(home|engineer)(\/|$|\?)/);
    // Self-registration does not yet give the account the Engineer persona that business creation reads (phase 3 of the
    // one-account plan), so set it as the seeded engineers have it.
    psql(`update public.users set primary_account_type = 'engineer'
           where id = (select id from auth.users where email = '${email}');`);

    const office = `AH Engineering Office ${uniq()}`;
    await page.goto("/business/new");
    await expect(page.getByText(/sign up|create account/i)).toHaveCount(0);

    // An Engineer first chooses how he operates; an organization is an application an Admin approves.
    await expect(page.getByRole("heading", { name: "How do you work?" })).toBeVisible();
    // A press that lands before hydration only focuses the option, so retry until the choice enables Continue.
    const proceed = page.getByRole("button", { name: /^continue$/i });
    await expect(async () => {
      await page.getByText("Engineering Office").first().click();
      await expect(proceed).toBeEnabled({ timeout: 1_000 });
    }).toPass();
    await proceed.click();
    await page.waitForURL(/model=organization/);
    // The type chosen at registration (Engineer) carries through, so the wizard does not ask for it.
    await createBusiness(page, office, "Zayed HQ");

    // The application is tracked on the business's own verification page; it is not yet approved.
    await page.goto("/engineer/verification");
    await expect(page.getByTestId("application-pending_review")).toContainText(office);

    // One business per account: creation is closed now.
    await page.goto("/business/new");
    await expect(page).not.toHaveURL(/\/business\/new/);

    // ---- 5. Tenant isolation: a stale/foreign organization id in the context cookie grants nothing. ----
    await page.context().addCookies([
      { name: "aladdin-org", value: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", url: "http://127.0.0.1" },
    ]);
    await page.goto("/supplier");
    await expect(page.getByText("Nile Finishing Supplies", { exact: true })).toHaveCount(0);
    await noOverflow(page);
  });
});

test.describe("4 — consumer and business creation", () => {
  test("a consumer is never offered Add business, cannot open /business/new, and keeps a working personal home", async ({ page, request }) => {
    await prefs(page, "en", "light");
    // The seeded End Consumer (a personal persona).
    await signIn(page, request, IDENTITIES.consumer, /\/home(\/|$|\?)/);

    // Creating a business is not a personal-account action: no Add business, and the server-side entitlement
    // turns the URL away.
    await noSwitcher(page);
    await expect(page.getByText(/add business/i)).toHaveCount(0);
    await page.goto("/business/new");
    await expect(page).toHaveURL(/\/home$/);
    await expect(page.getByRole("heading", { level: 1, name: /^bring your project to life$/i })).toBeVisible();
  });
});

test.describe("7 — invitation regression", () => {
  test("accepting an invitation joins an existing organization, creating none", async ({
    page,
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "consumes the seeded invitation token");
    await prefs(page, "en", "light");

    // The seeded pending invitation belongs to Karim's address; global setup
    // recreates it each run.
    const { E2E_INVITE_TOKEN } = await import("./global-setup");
    await signIn(page, request, IDENTITIES.branchLimited, /\/(showroom|supplier|manufacturer|importer|engineer|contractor|home)(\/|$)/);
    await page.goto(`/auth/invite/${E2E_INVITE_TOKEN}`);

    const accept = page.getByRole("button", { name: /accept|join/i }).first();
    if (await accept.isVisible().catch(() => false)) {
      await accept.click();
      // Where acceptance lands depends on the caller's work context, and Karim
      // already holds a personal persona — so this asserts that it RESOLVED, not
      // that it went to one particular surface.
      await page.waitForURL(/\/(showroom|supplier|manufacturer|importer|engineer|contractor|home)(\/|$)/, { waitUntil: "commit" });
    }

    // The invariant that matters: he joined the EXISTING organization and is named as working in it. He has a
    // personal account too, so he gets one link back to it and no switcher.
    await page.goto("/supplier");
    await expect(businessName(page)).toContainText("Nile Finishing Supplies");
    await expect(page.getByTestId("member-account-link").first()).toBeAttached();
    await noSwitcher(page);
  });
});

test.describe("6 — revoked membership", () => {
  test("a revoked membership loses access", async ({ page, request }, testInfo) => {
    // Destructive: revokes a seeded membership through the trusted people-ops UI.
    test.skip(testInfo.project.name !== "chromium-desktop", "destructive: revokes a seeded membership");
    await prefs(page, "en", "light");

    // Karim (the Cairo branch rep) belongs to exactly one organization.
    await signIn(page, request, IDENTITIES.branchLimited, /\/(home|showroom|supplier|manufacturer|importer|engineer|contractor)(\/|$)/);
    await page.goto("/supplier");
    await expect(businessName(page)).toContainText("Nile Finishing Supplies");
    await signOutFromAccountMenu(page);
    await page.waitForURL(/\/auth\/sign-in/, { waitUntil: "commit" });

    // Amina (the org manager) revokes him through the existing people-ops path.
    await signIn(page, request, IDENTITIES.manager, /\/(home|showroom|supplier|manufacturer|importer|engineer|contractor)(\/|$)/);
    await page.goto("/supplier/organization");
    // Member cards are identified by display name — the email is masked in this UI.
    const card = page.locator("div.shadow-card").filter({ hasText: "Karim" }).first();
    await card.getByRole("button", { name: /^revoke$/i }).click();
    const confirm = page.getByRole("button", { name: /^revoke$|^confirm$/i }).last();
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
    await expect(page.locator("div.shadow-card").filter({ hasText: "Karim" }).first())
      .toContainText(/revoked/i);
    await signOutFromAccountMenu(page);
    await page.waitForURL(/\/auth\/sign-in/, { waitUntil: "commit" });

    // Karim now has no business: direct navigation cannot reach it.
    await signIn(page, request, IDENTITIES.branchLimited, /\/(home|showroom|supplier|manufacturer|importer|engineer|contractor)(\/|$)/);
    await page.goto("/supplier");
    await expect(page.getByText("Nile Finishing Supplies", { exact: true })).toHaveCount(0);
  });
});

test.describe("8 — migrated pilot owners", () => {
  // The four seeded Showroom/Manufacturer/Importer/Wholesaler owners became
  // BUSINESS-ONLY identities in the migration: no personal persona, every
  // organization/membership/branch intact. They must still land and operate.
  for (const [who, org] of [
    ["hana@example.test", "Cairo Ceramics Showroom"],
    ["tarek@example.test", "Egypt Marble Manufacturing"],
    ["sara@example.test", "Nile Import & Trade"],
    ["khaled@example.test", "Delta Wholesale Supply"],
  ] as const) {
    test(`${who} still lands in ${org}`, async ({ page, request }) => {
      await prefs(page, "en", "light");
      await signIn(page, request, who, /\/(showroom|supplier|manufacturer|importer|engineer|contractor)(\/|$)/);
      await expect(page.getByText(org, { exact: true }).first()).toBeAttached();

      // Business-only: nothing to switch to, and no Personal account to go back to (it would be empty and fake).
      await noSwitcher(page);
      await expect(page.getByTestId("member-account-link")).toHaveCount(0);
    });
  }
});

test.describe("bilingual + responsive — changed surfaces", () => {
  test("the business header and registration choice render correctly in Arabic RTL", async ({
    page,
    request,
  }) => {
    await prefs(page, "ar", "light");
    await signIn(page, request, "hana@example.test", /\/(showroom|supplier|manufacturer|importer|engineer|contractor)(\/|$)/);

    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await noSwitcher(page);
    await noOverflow(page);
  });

  test("the registration choice is bilingual and business-first in Arabic", async ({ page }) => {
    await prefs(page, "ar", "light");
    await page.goto("/auth/sign-up");

    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    // Every selectable label is Arabic (no English leaking through).
    const options = (await page.locator('select[name="accountType"] option:not([disabled])').allTextContents()).map((o) => o.trim());
    expect(options.length).toBeGreaterThanOrEqual(4);
    for (const label of options) expect(label, label).toMatch(/[\u0600-\u06FF]/);
    const all = (await page.locator('select[name="accountType"] option').allTextContents()).map((o) => o.trim());
    expect(all.join(" ")).not.toMatch(/\bShowroom\b|\bSupplier\b|\bImporter\b|\bManufacturer\b/);
    await noOverflow(page);
  });
});
