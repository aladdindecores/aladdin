import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithI18n } from "@/test/render";
import { getMessages } from "@/lib/i18n/translate";
import NewRfqPage from "./page";

vi.mock("server-only", () => ({}));
const state = vi.hoisted(() => ({ base: "/showroom", locale: "en" as "en" | "ar", capabilities: ["rfq.create"] }));
vi.mock("next/navigation", () => ({ notFound: vi.fn(), usePathname: () => state.base, useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/workspace/module-base", () => ({ moduleBase: async () => state.base }));
vi.mock("@/server/queries/page-context", () => ({
  getPageContext: async () => ({ supabase: {}, locale: state.locale, org: { organizationId: "org-1", orgType: "showroom_dealer", capabilities: state.capabilities } }),
}));
vi.mock("@/server/queries/commerce", () => ({ getCatalogProduct: vi.fn() }));
vi.mock("@/features/commerce/rfq-form", () => ({ RfqForm: () => null }));

const open = async () => renderWithI18n(<>{await NewRfqPage({ searchParams: Promise.resolve({}) })}</>, state.locale);

describe("a new request opened without a product", () => {
  beforeEach(() => Object.assign(state, { base: "/showroom", locale: "en", capabilities: ["rfq.create"] }));

  it.each([["/showroom", "en"], ["/contractor", "ar"]] as const)("sends the buyer to the catalog of %s (%s)", async (base, locale) => {
    Object.assign(state, { base, locale });
    await open();
    expect(screen.getByRole("link", { name: getMessages(locale).nav.catalog })).toHaveAttribute("href", `${base}/catalog`);
  });
  it("tells a member who may not request prices so, instead of sending them to the catalog", async () => {
    state.capabilities = ["catalog.read"];
    await open();
    expect(screen.queryByRole("link", { name: "Browse products" })).toBeNull();
    expect(screen.getByText(getMessages("en").commerce.rfq.deniedTitle)).toBeInTheDocument();
  });
});
