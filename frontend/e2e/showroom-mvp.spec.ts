import { test, expect, type Page } from "@playwright/test";
import { IDENTITIES, signIn } from "./helpers/auth";
import { archiveUnifiedProducts, createUnifiedProduct } from "./helpers/fixtures";

/**
 * Sprint 14 — showroom MVP completeness.
 *
 * Signed in as the SHOWROOM/DEALER organization (Cairo Ceramics), not as Org A.
 * Org A is a supplier and Org B a design office; neither has the buying history,
 * the shortlist or the delivery work that the buyer-first showroom IA exists to
 * show, so testing the showroom experience through them proved only that the
 * pages render empty.
 *
 * The assertions target what the sprint claims: the sidebar is grouped, the
 * ambiguous pages state one perspective, every module renders REAL data, no raw
 * capability key or fixture label reaches the client, and neither locale leaks
 * the other's language.
 */

/**
 * The app's default locale is ARABIC (`APP_DEFAULT_LOCALE`), so an English
 * assertion must set the cookie explicitly — the same convention the other specs
 * use. Locale lives only in a cookie, never in the URL.
 */
async function prefs(page: Page, locale: "en" | "ar") {
  await page.context().addCookies([{ name: "NEXT_LOCALE", value: locale, url: "http://127.0.0.1" }]);
}

/** Fail the test on any console error — a page that "renders" while throwing is not done. */
function guardConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("pageerror", (e) => errors.push(String(e)));
  return errors;
}

const ROUTES = [
  "/showroom/home",
  "/showroom/rfqs",
  "/showroom/quotations",
  "/showroom/orders",
  "/showroom/projects",
  "/showroom/catalog",
  "/showroom/saved",
  "/showroom/technicians",
  "/showroom/organization",
  "/showroom/reports",
  "/showroom/settings",
] as const;

/**
 * The VISIBLE instance of some text.
 *
 * `DataTable` renders every row twice — a semantic table from `tablet` up and a
 * stacked card list below it — with one of the two `display:none` at any given
 * width. A plain `.first()` therefore lands on the hidden copy on mobile and
 * fails a visibility assertion that is actually satisfied on screen.
 */
function visibleText(page: Page, text: string | RegExp) {
  return page.getByText(text).filter({ visible: true }).first();
}

/** Nothing in the workspace may scroll the page sideways at any width. */
async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "horizontal overflow in px").toBeLessThanOrEqual(0);
}

test.describe("showroom workspace", () => {
  test("every showroom route renders without console errors or sideways scroll", async ({
    page,
    request,
  }) => {
    const errors = guardConsole(page);
    await prefs(page, "en");
    await signIn(page, request, IDENTITIES.showroom);

    for (const route of ROUTES) {
      await page.goto(route);
      await expect(page.locator("main h1").first(), `${route} has a page title`).toBeVisible();
      await expectNoHorizontalOverflow(page);
      expect(errors, `console errors on ${route}: ${errors.join(" | ")}`).toEqual([]);
    }
  });

  test("the sidebar is grouped into the RC2 workspace sections", async ({ page, request }, testInfo) => {
    // The grouped rail is the DESKTOP/tablet chrome. Mobile deliberately collapses
    // to a five-item bottom bar, asserted separately below.
    test.skip(testInfo.project.name === "chromium-mobile", "grouped rail is tablet-and-up chrome");
    await prefs(page, "en");
    await signIn(page, request, IDENTITIES.showroom);
    await page.goto("/showroom/home");

    // The sectioned sidebar (features/showroom-shell/showroom-sectioned-sidebar.tsx): Home, one section per group
    // (a section with a single page is that page), Settings last. Only the picked section lists its pages.
    const nav = page.getByRole("navigation", { name: "Primary navigation" }).first();
    // "Marketplace" is only drawn for an organization a platform admin approved as a seller (or that may request it), so it is not asserted here.
    const sections = ["Purchasing", "Sales", "Products", "Network", "Business management"];
    for (const group of sections) {
      await expect(nav.getByRole("button", { name: group, exact: true })).toBeVisible();
    }
    for (const label of ["Home", "Team", "Settings"]) {
      await expect(nav.getByRole("link", { name: label, exact: true })).toBeVisible();
    }

    // Every module an owner may use is one click away: open each section in turn and collect what it lists.
    const seen = new Set<string>();
    for (const group of sections) {
      await nav.getByRole("button", { name: group, exact: true }).click();
      await expect(nav.getByRole("button", { name: group, exact: true })).toHaveAttribute("aria-expanded", "true");
      for (const text of await nav.getByRole("link").allInnerTexts()) seen.add(text.trim());
    }
    for (const label of [
      "Direct RFQs",
      "Supplier quotations received",
      "Purchase orders",
      "Direct RFQs received",
      "Quotations sent to customers",
      "Customers",
      "Leads",
      "Follow-ups",
      "Browse products",
      "Offers",
      "Saved products",
      "My products",
      "My offers",
      "Showrooms",
      "Manufacturers",
      "Importers",
      "Suppliers",
      "Contractors",
      "Engineers",
      "Craftsmen",
      "Job opportunities",
      "Projects",
      "Reports & analytics",
      "Points",
      "Business verification",
    ]) {
      expect(seen, `sidebar lists "${label}"`).toContain(label);
    }
    expect(seen).not.toContain("Purchase requests");
    // The Network section lists one page per kind of business (organizations; engineers and contractors are organizations).
    // Shared purchase requests (Milestone D) has no screen yet, so it is never offered (asserted above).
  });

  test("no raw organization-type identifier reaches the showroom's own surfaces", async ({
    page,
    request,
  }) => {
    await prefs(page, "en");
    await signIn(page, request, IDENTITIES.showroom);

    // Supplier is one of the nine canonical public account types (lib/taxonomy/accounts.ts), so the directory's
    // type labels say "Supplier", "Manufacturer" and "Importer". What must never show is the database identifier.
    for (const route of ["/showroom/home", "/showroom/saved", "/showroom/reports", "/showroom/catalog"]) {
      await page.goto(route);
      const text = await page.locator("main").innerText();
      expect(text, `raw org_type on ${route}`).not.toMatch(/\b(showroom_dealer|engineer|contractor)\b/);
    }
  });

  test("the dashboard shows real purchasing data, not an empty shell", async ({ page, request }) => {
    await prefs(page, "en");
    await signIn(page, request, IDENTITIES.showroom);
    await page.goto("/showroom/home");
    await page.waitForURL(/\/showroom\/home$/);
    await expect(page.locator("main h1")).toHaveText("Welcome to your showroom");

    // Total purchases is an aggregate of seeded orders — a live figure, never a
    // constant in a component.
    const main = page.locator("main");
    await expect(main.getByRole("heading", { name: "Total purchases", exact: true })).toBeVisible();
    await expect(main).toContainText("EGP");
    for (const card of ["Orders awaiting execution", "Incoming quotations", "Direct RFQs"]) {
      await expect(main.getByRole("heading", { name: card, exact: true })).toBeVisible();
    }

    // The seeded quotations and products are listed, not an empty state.
    const quotations = main.getByRole("region", { name: "Latest incoming quotations" });
    await expect(quotations.getByRole("listitem").first()).toBeVisible();
    const discover = main.getByRole("region", { name: "Discover new products" });
    await expect(discover.getByRole("listitem").first()).toBeVisible();

    // The category chart is an accessible image with its own name, so this asserts the
    // chart EXISTS rather than that some <svg> is on the page.
    await expect(main.getByRole("img", { name: "Purchasing by category" })).toBeVisible();
  });

  test("reports filters narrow the report and stay in the URL", async ({ page, request }) => {
    await prefs(page, "en");
    await signIn(page, request, IDENTITIES.showroom);
    await page.goto("/showroom/reports");

    await expect(page.locator("main h1")).toHaveText("Reports & analytics");
    await expect(page.getByRole("img", { name: "Purchase value over time" })).toBeVisible();
    await expect(page.getByRole("img", { name: "Spend by category" })).toBeVisible();

    // A filtered report must be a shareable URL, and the page must survive being
    // loaded straight from that URL rather than only through the control.
    await page.goto("/showroom/reports?category=finishing");
    await expect(page.locator("main h1")).toHaveText("Reports & analytics");
    await expect(page.getByRole("img", { name: "Spend by category" })).toBeVisible();

    // An unknown filter value is ignored rather than passed to the database.
    await page.goto("/showroom/reports?category=not-a-category&period=forever");
    await expect(page.locator("main h1")).toHaveText("Reports & analytics");
  });

  test("purchase requests and incoming offers each lead with one perspective", async ({
    page,
    request,
  }) => {
    await prefs(page, "en");
    await signIn(page, request, IDENTITIES.showroom);

    await page.goto("/showroom/rfqs");
    await expect(page.locator("main h1")).toHaveText("Direct RFQs");
    // The showroom both buys and sells, so the sell side is present — as a TAB,
    // not a second stacked list competing for the same heading.
    const rfqTabs = page.getByRole("navigation", { name: "Direct RFQs" });
    await expect(rfqTabs.getByRole("link", { name: /We asked for/ })).toBeVisible();
    await expect(rfqTabs.getByRole("link", { name: /Asked of us/ })).toBeVisible();

    // Assert the tab's TARGET rather than racing the client router's hydration.
    await expect(rfqTabs.getByRole("link", { name: /Asked of us/ })).toHaveAttribute(
      "href",
      "/showroom/rfqs?view=received",
    );
    await page.goto("/showroom/rfqs?view=received");
    await expect(page.locator("main h1")).toHaveText("Incoming demand");
    await expect(
      page.getByRole("navigation", { name: "Direct RFQs" }).getByRole("link", {
        name: /Asked of us/,
      }),
    ).toHaveAttribute("aria-current", "page");

    await page.goto("/showroom/quotations");
    await expect(page.locator("main h1")).toHaveText("Incoming offers");
    const offerTabs = page.getByRole("navigation", { name: "Incoming offers" });
    await expect(offerTabs.getByRole("link", { name: /Offers we received/ })).toBeVisible();

    // The supplying side of orders has its own entry under Sales.
    await page.goto("/showroom/orders?view=received");
    await expect(page.locator("main h1")).toHaveText("Orders");
  });

  test("technicians lists tradespeople only; engineers and contractors are Network pages of organizations", async ({
    page,
    request,
  }) => {
    await prefs(page, "en");
    await signIn(page, request, IDENTITIES.showroom);
    await page.goto("/showroom/technicians");

    await expect(page.locator("main h1")).toHaveText("Technicians");
    await expect(visibleText(page, "Installers and on-site trades you can bring onto a job.")).toBeVisible();
    // There is no consultants tab any more: a person is a tradesperson, a business is an organization.
    await expect(page.getByRole("navigation", { name: "Technicians" })).toHaveCount(0);
    await expect(visibleText(page, "Ceramic and porcelain tiling")).toBeVisible();

    await page.goto("/showroom/network/engineers");
    await expect(page.locator("main h1")).toHaveText("Engineers");
    await page.goto("/showroom/network/suppliers");
    await expect(page.locator("main h1")).toHaveText("Suppliers");
  });

  test("projects shows value, site and dates for real delivery work", async ({ page, request }) => {
    await prefs(page, "en");
    await signIn(page, request, IDENTITIES.showroom);
    await page.goto("/showroom/projects");

    await expect(page.locator("main h1")).toHaveText("Projects");
    await expect(visibleText(page, "Maadi apartment finishing")).toBeVisible();
    // Value comes from the order the project delivers, so it must be a real figure.
    await expect(page.locator("main")).toContainText("EGP");
  });

  test("the team screen never shows a raw capability key", async ({ page, request }) => {
    await prefs(page, "en");
    await signIn(page, request, IDENTITIES.showroom);
    await page.goto("/showroom/organization");

    await expect(page.locator("main h1")).toHaveText("Team");
    const text = await page.locator("main").innerText();
    // The exact identifiers the sprint brief called out, plus the general shape.
    for (const key of ["org.manage", "org.members.manage", "sales.read", "sales.write", "catalog.publish"]) {
      expect(text, `raw capability key "${key}" is on screen`).not.toContain(key);
    }
    // Their human replacements are.
    await expect(visibleText(page, "Full business management")).toBeVisible();
  });

  test("settings covers the business, the workspace and the account", async ({ page, request }) => {
    await prefs(page, "en");
    await signIn(page, request, IDENTITIES.showroom);
    // RC2: one Settings page with a section rail (business, activities, branches, members, the person's own
    // account, appearance, support); /showroom/settings is framed by the Showroom shell and lands here.
    await page.goto("/showroom/settings");
    await expect(page.locator("main h1")).toHaveText("Settings");
    const sections = page.getByRole("navigation", { name: "Settings sections" });
    for (const label of ["Business profile", "Business activities", "Branches", "Members & access", "Personal account", "Appearance & language", "Support"]) {
      await expect(sections.getByRole("link", { name: label, exact: true })).toBeVisible();
    }
    // The business section leads to the Verified badge request.
    await expect(page.getByTestId("settings-business-verification-link")).toBeVisible();

    await sections.getByRole("link", { name: "Personal account", exact: true }).click();
    await page.waitForURL(/section=account/);
    await expect(page.getByTestId("identity-card")).toBeVisible();

    await page.goto("/showroom/settings?section=support");
    await expect(page.locator("main").getByRole("link", { name: "Contact support" })).toBeVisible();

    // No invented billing/notification systems, in any section.
    for (const section of ["business", "activities", "branches", "access", "account", "appearance", "support"]) {
      await page.goto(`/showroom/settings?section=${section}`);
      const text = await page.locator("main").innerText();
      for (const absent of ["Billing", "Subscription", "Integrations"]) {
        expect(text, `${absent} is not a system this product has (${section})`).not.toContain(absent);
      }
    }
  });

  test.describe("unified products", () => {
    const SHORTLISTED = "E2E Shortlisted Wallpaper";
    const BROWSED = "E2E Browsed Wallpaper";
    let slugs: string[] = [];

    test.beforeAll(() => {
      slugs = [
        createUnifiedProduct(SHORTLISTED, { orgId: "9c000000-cccc-4ccc-8ccc-000000000001", email: IDENTITIES.showroom }),
        createUnifiedProduct(BROWSED),
      ];
    });
    test.afterAll(() => archiveUnifiedProducts(slugs));

    test("catalog and shortlist show the unified product cards", async ({ page, request }) => {
      await prefs(page, "en");
      await signIn(page, request, IDENTITIES.showroom);

      await page.goto("/showroom/catalog");
      await expect(page.locator("main li").filter({ hasText: BROWSED }).first()).toBeVisible();

      await page.goto("/showroom/saved");
      await expect(page.locator("main h1")).toHaveText("Saved products");
      await expect(page.locator("main li").filter({ hasText: SHORTLISTED }).first()).toBeVisible();
    });

    test("saving a product from the catalog puts it on the shortlist and removes cleanly", async ({
      page,
      request,
    }) => {
      await prefs(page, "en");
      await signIn(page, request, IDENTITIES.showroom);
      await page.goto("/showroom/catalog");

      const card = page.locator("main li").filter({ hasText: BROWSED }).first();
      const save = card.getByRole("button", { name: "Save product" });
      await expect(save).toBeVisible();
      await save.click();

      // The toggle flips in place — the same control now offers the inverse action.
      await expect(card.getByRole("button", { name: "Remove from saved" })).toBeVisible();

      // Undo, so the shortlist is left as the fixtures made it.
      await card.getByRole("button", { name: "Remove from saved" }).click();
      await expect(card.getByRole("button", { name: "Save product" })).toBeVisible();
    });
  });

  test("mobile reaches every module: four in the bar, the rest behind More", async ({
    page,
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-mobile", "mobile chrome only");
    await prefs(page, "en");
    await signIn(page, request, IDENTITIES.showroom);
    await page.goto("/showroom/home");

    const bar = page.getByRole("navigation", { name: "Workspace" });
    await expect(bar.getByRole("listitem")).toHaveCount(5);
    for (const label of ["Home", "Purchase requests", "Incoming offers", "Orders & purchases"]) {
      await expect(bar.getByRole("link", { name: label, exact: true })).toBeVisible();
    }

    // Everything past the fourth item must still be reachable — otherwise the
    // grouped IA would simply hide Projects, Team, Reports and Settings on a phone.
    await bar.getByRole("button", { name: "More" }).click();
    const sheet = page.getByRole("navigation", { name: "More" });
    for (const label of ["Distributors", "Technicians", "Institutions", "Projects", "Team", "Reports", "Settings"]) {
      await expect(sheet.getByRole("link", { name: label, exact: true })).toBeVisible();
    }

    await sheet.getByRole("link", { name: "Projects", exact: true }).click();
    await page.waitForURL(/\/showroom\/projects/);
    // Navigating closes the sheet rather than leaving it over the new page.
    await expect(sheet).toBeHidden();
  });

  test("the language control flips the workspace to RTL", async ({ page, request }) => {
    await prefs(page, "en");
    await signIn(page, request, IDENTITIES.showroom);
    await page.goto("/showroom/home");

    // RC2: the Showroom top bar carries the language toggle (named "Language", showing ع) next to the theme
    // switch; Settings > Appearance & language has the same control.
    const languageButton = page.locator("header").getByRole("button", { name: "Language", exact: true });
    await expect(languageButton).toBeVisible();
    // A press that lands before hydration is lost (the server-rendered button has no handler yet), which left <html dir>
    // on ltr for the whole assertion window. Wait for React's props on the button; the press is never repeated, since a
    // second press after a slow first one would toggle back to English.
    await languageButton.evaluate(
      (node) =>
        new Promise<void>((resolve) => {
          const hydrated = () => Object.keys(node).some((key) => key.startsWith("__reactProps$"));
          const tick = () => (hydrated() ? resolve() : setTimeout(tick, 50));
          tick();
        }),
    );
    await languageButton.click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  });

  test("every showroom route renders Arabic RTL with no English leaking in", async ({
    page,
    request,
  }) => {
    // Set the locale cookie directly rather than clicking through the switch: the
    // switch is covered above, and this test is about the RENDERED pages, which
    // must not depend on a client-side transition having settled first.
    await prefs(page, "ar");
    await signIn(page, request, IDENTITIES.showroom);

    for (const route of ROUTES) {
      await page.goto(route);
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      await expect(page.locator("main h1").first(), `${route} has a page title`).toBeVisible();
      await expectNoHorizontalOverflow(page);
    }

    await page.goto("/showroom/home");
    const nav = page.getByRole("navigation", { name: "التنقل الرئيسي" }).first();
    const navText = (await nav.innerText()).trim();
    // Any run of three or more Latin letters in the Arabic sidebar is a leak.
    expect(navText.match(/[A-Za-z]{3,}/g) ?? [], `English in the Arabic nav: ${navText}`).toEqual([]);

    // The same rule for the headings of every module this sprint touched, where
    // new copy is most likely to have been left untranslated.
    for (const route of [
      "/showroom/technicians",
      "/showroom/reports",
      "/showroom/settings",
      "/showroom/projects",
    ]) {
      await page.goto(route);
      const heading = (await page.locator("main h1").first().innerText()).trim();
      expect(heading.match(/[A-Za-z]{3,}/g) ?? [], `English heading on ${route}: ${heading}`).toEqual([]);
    }

  });
});
