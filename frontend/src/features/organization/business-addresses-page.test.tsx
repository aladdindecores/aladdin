import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";

const state = vi.hoisted(() => ({ ctx: null as null | { supabase: object; locale: "ar" | "en"; org: { organizationId: string; capabilities: string[]; branches: { id: string; name: string }[] } } }));
vi.mock("@/server/queries/page-context", () => ({ getPageContext: async () => state.ctx }));
const env = vi.hoisted(() => ({ ordering: true, phone: "+201012345678" as string | null }));
vi.mock("@/lib/env", () => ({ isMarketplaceOrderingEnabled: () => env.ordering }));
vi.mock("@/server/queries/business-account", () => ({ loadBusinessAccount: async () => ({ contactPhone: env.phone }) }));
vi.mock("@/features/organization/branches-card", () => ({
  BranchesCard: ({ canManageBranches, org, defaultRecipientPhone }: { canManageBranches: boolean; org: { branches: unknown[] }; defaultRecipientPhone?: string | null }) => <p data-testid="card">{`${canManageBranches} ${org.branches.length} ${defaultRecipientPhone}`}</p>,
}));

import BusinessAddressesPage from "./business-addresses-page";

const ctx = (capabilities: string[], branches = [{ id: "b1", name: "Main" }]) => ({ supabase: {}, locale: "en" as const, org: { organizationId: "o1", capabilities, branches } });
const show = async (from?: string) => render(<>{await BusinessAddressesPage({ searchParams: Promise.resolve({ from }) })}</>);

describe("BusinessAddressesPage", () => {
  beforeEach(() => { state.ctx = null; env.ordering = true; env.phone = "+201012345678"; });

  it.each([[["org.manage"], "true 1 +201012345678"], [["branch.manage"], "true 1 +201012345678"], [["catalog.read"], "false 1 +201012345678"]])("passes manage rights from %j", async (capabilities, expected) => {
    state.ctx = ctx(capabilities);
    expect((await show()).getByTestId("card").textContent).toBe(expected);
  });
  it("renders the card for a business with no branch", async () => {
    state.ctx = ctx(["org.manage"], []);
    expect((await show()).getByTestId("card").textContent).toBe("true 0 +201012345678");
  });
  it("offers the way back to checkout only when asked and only to the fixed target", async () => {
    state.ctx = ctx(["org.manage"]);
    const first = await show("checkout");
    expect(first.getByRole("link").getAttribute("href")).toBe("/market/checkout");
    first.unmount();
    const second = await show("https://evil.test");
    expect(second.queryByRole("link")).toBeNull();
    second.unmount();
    env.ordering = false;
    expect((await show("checkout")).queryByRole("link")).toBeNull();
  });
  it("starts the recipient number empty when the account has none", async () => {
    state.ctx = ctx(["org.manage"]);
    env.phone = null;
    expect((await show()).getByTestId("card").textContent).toBe("true 1 null");
  });
  it("renders nothing without an active business", async () => {
    expect((await show()).container).toBeEmptyDOMElement();
  });
});
