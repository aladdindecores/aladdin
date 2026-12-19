import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";

const state = vi.hoisted(() => ({ ctx: null as null | { supabase: object; locale: "ar" | "en"; org: { organizationId: string; capabilities: string[]; branches: { id: string; name: string }[] } } }));
vi.mock("@/server/queries/page-context", () => ({ getPageContext: async () => state.ctx }));
vi.mock("@/features/organization/branches-card", () => ({
  BranchesCard: ({ canManageBranches, org }: { canManageBranches: boolean; org: { branches: unknown[] } }) => <p data-testid="card">{`${canManageBranches} ${org.branches.length}`}</p>,
}));

import BusinessAddressesPage from "./business-addresses-page";

const ctx = (capabilities: string[], branches = [{ id: "b1", name: "Main" }]) => ({ supabase: {}, locale: "en" as const, org: { organizationId: "o1", capabilities, branches } });
const show = async () => render(<>{await BusinessAddressesPage()}</>);

describe("BusinessAddressesPage", () => {
  beforeEach(() => { state.ctx = null; });

  it.each([[["org.manage"], "true 1"], [["branch.manage"], "true 1"], [["catalog.read"], "false 1"]])("passes manage rights from %j", async (capabilities, expected) => {
    state.ctx = ctx(capabilities);
    expect((await show()).getByTestId("card").textContent).toBe(expected);
  });
  it("renders the card for a business with no branch", async () => {
    state.ctx = ctx(["org.manage"], []);
    expect((await show()).getByTestId("card").textContent).toBe("true 0");
  });
  it("renders nothing without an active business", async () => {
    expect((await show()).container).toBeEmptyDOMElement();
  });
});
