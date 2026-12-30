import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithI18n } from "@/test/render";
import QuotationsPage from "../quotations/page";
import RequestsPage from "../rfqs/page";
import OrdersPage from "./page";

vi.mock("server-only", () => ({}));
const state = vi.hoisted(() => ({ orgType: "showroom_dealer", base: "/showroom" }));
vi.mock("next/navigation", () => ({
  usePathname: () => state.base,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/workspace/module-base", () => ({ moduleBase: async () => state.base }));
vi.mock("@/server/queries/page-context", () => ({
  getPageContext: async () => ({
    supabase: {},
    locale: "en",
    org: { organizationId: "org-1", orgType: state.orgType, capabilities: ["org.manage"] },
  }),
}));
vi.mock("@/server/queries/execution", () => ({ listOrders: async () => [] }));
vi.mock("@/server/queries/commerce", () => ({ listRfqs: async () => [], listQuotations: async () => [] }));

type Page = (props: { searchParams: Promise<{ view?: string }> }) => Promise<React.ReactNode>;
async function open(page: Page, view?: string) {
  renderWithI18n(<>{await page({ searchParams: Promise.resolve({ view }) })}</>, "en");
  return screen.getByRole("heading", { level: 1 }).textContent;
}

describe("each list is titled for the side that is open, not for the account type", () => {
  beforeEach(() => Object.assign(state, { orgType: "showroom_dealer", base: "/showroom" }));

  it("a showroom's purchases keep the buyer's titles", async () => {
    expect(await open(RequestsPage)).toContain("Direct RFQs");
  });
  it("a showroom's received requests read as the seller's work", async () => {
    expect(await open(RequestsPage, "received")).toContain("Incoming demand");
  });
  it("a showroom's sent quotations read as the seller's work", async () => {
    expect(await open(QuotationsPage, "sent")).toContain("Quotations");
  });
  it("Customer orders opens on the received side even before the first order", async () => {
    expect(await open(OrdersPage, "received")).toMatch(/^Orders(?! & purchases)/);
    expect(screen.getByRole("link", { name: /Ordered from us/ })).toHaveAttribute("aria-current", "page");
  });
  it("a showroom that never sold sees no selling tab among its purchases", async () => {
    expect(await open(OrdersPage)).toContain("Orders & purchases");
    expect(screen.queryByRole("link", { name: /Ordered from us/ })).toBeNull();
  });

  it("a supplier's orders open on the received side, even before the first order", async () => {
    Object.assign(state, { orgType: "supplier", base: "/supplier" });
    expect(await open(OrdersPage)).toMatch(/^Orders(?! & purchases)/);
  });
  it("a supplier's own purchases are titled as purchases", async () => {
    Object.assign(state, { orgType: "supplier", base: "/supplier" });
    expect(await open(OrdersPage, "placed")).toContain("Orders & purchases");
  });
});
