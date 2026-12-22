import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/components/layout/context-switchers", () => ({ BranchSwitcher: () => null, WorkspaceContextMobile: () => null }));
vi.mock("@/components/layout/app-header", () => ({
  AppHeader: ({ context }: { context?: ReactNode }) => <header>{context}</header>,
  HeaderSeparator: () => null,
}));
vi.mock("@/components/layout/app-shell", () => ({
  AppShell: ({ header, children }: { header: ReactNode; children: ReactNode }) => (
    <div>
      {header}
      {children}
    </div>
  ),
}));
vi.mock("@/components/layout/b2b-sectioned-sidebar", () => ({ B2BSectionedSidebar: () => null }));
vi.mock("@/components/layout/workspace-nav", () => ({ MobileNav: () => null }));
vi.mock("@/features/sales/sales-realtime", () => ({ SalesRealtime: () => null }));
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => ({}) }));
vi.mock("@/server/queries/marketplace-seller", () => ({ loadMarketplaceSellerStatus: async () => null }));

import { WorkspaceShell } from "./workspace-shell";
import type { WorkspaceEntry } from "@/lib/workspace/model";
import type { WorkspaceContext } from "@/server/queries/context";

const business = (orgType: string, relationship: "owner" | "manager" | "member"): WorkspaceEntry => ({
  kind: "business",
  organizationId: "o1",
  name: "Nile",
  orgType,
  relationship,
});

async function renderShell(entries: WorkspaceEntry[], orgType = "showroom_dealer") {
  const workspace = {
    entries,
    active: {
      organizationId: "o1",
      organizationName: "Nile",
      orgType,
      capabilities: [],
      branches: [],
      activeBranchId: null,
      canManageSales: false,
    },
  } as unknown as WorkspaceContext;
  const tree = await WorkspaceShell({ workspace, children: <p>b2b body</p> });
  return render(tree as React.ReactElement);
}

describe("B2B WorkspaceShell — one business, no switcher", () => {
  it("shows an owner the business name, with no switcher and no way to a Personal account", async () => {
    const { container } = await renderShell([business("supplier", "owner")], "supplier");
    expect(screen.getByTestId("business-name").textContent).toBe("Nile");
    expect(screen.queryByTestId("workspace-switcher")).toBeNull();
    expect(screen.queryByTestId("workplace-switcher")).toBeNull();
    expect(container.querySelector('a[href="/home"]')).toBeNull();
  });

  it("gives a member the way back to their own account", async () => {
    await renderShell([{ kind: "personal", name: "P", persona: "sales" }, business("showroom_dealer", "member")]);
    expect(screen.getByTestId("member-account-link").getAttribute("href")).toBe("/home");
  });
});
