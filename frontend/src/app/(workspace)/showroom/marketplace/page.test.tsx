import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ status: "pending" as string | null }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("notFound");
  },
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));
vi.mock("@/lib/env", () => ({ isMarketplacePreviewEnabled: () => true }));
vi.mock("@/server/queries/page-context", () => ({
  getPageContext: async () => ({ supabase: {}, locale: "en", org: { organizationId: "o1", orgType: "showroom_dealer", capabilities: ["org.manage"] } }),
}));
vi.mock("@/server/queries/marketplace-seller", () => ({
  loadMarketplaceSellerStanding: async () => (state.status ? { status: state.status } : null),
}));
vi.mock("@/features/marketplace/seller/standing-panel", () => ({ SellerStandingPanel: () => null }));

import MarketplaceApprovalPage from "./page";

beforeEach(() => {
  state.status = "pending";
});

describe("/showroom/marketplace (the approval request)", () => {
  it("sends an approved seller straight to their Marketplace products", async () => {
    state.status = "approved";
    await expect(MarketplaceApprovalPage()).rejects.toThrow("redirect:/showroom/marketplace/products");
  });

  it.each([null, "pending", "rejected", "suspended", "revoked"])("still shows the request page when the standing is %s", async (status) => {
    state.status = status;
    await expect(MarketplaceApprovalPage()).resolves.toBeTruthy();
  });
});
