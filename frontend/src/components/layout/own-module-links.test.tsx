import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithI18n } from "@/test/render";
import { B2BSectionedSidebar } from "@/components/layout/b2b-sectioned-sidebar";
import { MobileNav, Sidebar } from "@/components/layout/workspace-nav";
import { NAV_HREFS } from "@/components/layout/global-search";
import { QuickActions } from "@/features/home/quick-actions";
import { allowedNavKeys, NO_OWN_PRODUCTS_MARKER } from "@/lib/nav/modules";
import { commerceStance } from "@/lib/workspace/supply-side";
import { OWN_MODULES } from "@/lib/workspace/showroom-routes";
import { getMessages } from "@/lib/i18n/translate";

vi.mock("server-only", () => ({}));
const nav = vi.hoisted(() => ({ pathname: "/supplier" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const TYPES = Object.entries(OWN_MODULES);
/** What an owner of this account type is offered; the shell marks a type that owns no products. */
const capabilitiesOf = (type: string) => (type === "contractor" ? ["org.manage", NO_OWN_PRODUCTS_MARKER] : ["org.manage"]);
const hrefs = () => screen.queryAllByRole("link").map((a) => a.getAttribute("href") ?? "");

describe.each(TYPES)("a %s account is offered no /showroom link", (type, prefix) => {
  const caps = capabilitiesOf(type);
  const stance = commerceStance(type);

  it("in the sidebar and the phone bar", () => {
    nav.pathname = prefix;
    renderWithI18n(<><Sidebar allowed={caps} stance={stance} /><MobileNav allowed={caps} stance={stance} /></>, "en");
    expect(hrefs().length).toBeGreaterThan(0);
    expect(hrefs().filter((h) => h.startsWith("/showroom"))).toEqual([]);
  });

  it("in the search palette", () => {
    const targets = allowedNavKeys(caps, stance).map((key) => NAV_HREFS[key]);
    expect(targets.filter((h) => h.startsWith("/showroom"))).toEqual([]);
  });

  it("in the home quick actions", () => {
    renderWithI18n(<QuickActions base={prefix} m={getMessages("en")} capabilities={caps} stance={stance} />, "en");
    expect(hrefs().filter((h) => h.startsWith("/showroom"))).toEqual([]);
  });

  it(type === "contractor" ? "with no product or offer entry" : "with My products and My offers under its own address", () => {
    nav.pathname = prefix;
    renderWithI18n(<Sidebar allowed={caps} stance={stance} />, "en");
    const own = [`${prefix}/my-products`, `${prefix}/my-offers`];
    if (type === "contractor") expect(hrefs().filter((h) => own.includes(h))).toEqual([]);
    else expect(hrefs()).toEqual(expect.arrayContaining(own));
  });
});

/* The two server components below are too data-bound to render here: their source must not spell the address at all. */
describe.each(["features/home/supply-dashboard.tsx", "app/(workspace)/_shared/rfqs/page.tsx", "features/home/quick-actions.tsx"])("%s", (file) => {
  it("builds its links from the caller's module", () => {
    expect(readFileSync(resolve(__dirname, "../..", file), "utf8")).not.toMatch(/["'`]\/showroom\//);
  });
});

/* The shell's real sidebar, footer included: its points card defaulted to the Showroom's address. */
describe.each(TYPES)("a %s account's module sidebar", (type, prefix) => {
  it("has no /showroom link anywhere, footer included", () => {
    nav.pathname = prefix;
    renderWithI18n(<B2BSectionedSidebar initialMode="expanded" allowed={capabilitiesOf(type)} stance={commerceStance(type)} accountBase={prefix} />, "en");
    expect(hrefs()).toContain(`${prefix}/points`);
    expect(hrefs().filter((h) => h.startsWith("/showroom"))).toEqual([]);
  });
});

describe("product search results", () => {
  it("open in the caller's module", () => {
    expect(readFileSync(resolve(__dirname, "../..", "server/actions/search.ts"), "utf8")).not.toMatch(/["'`]\/showroom\//);
  });
});
