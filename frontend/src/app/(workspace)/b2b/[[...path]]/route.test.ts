import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const state = vi.hoisted(() => ({ active: { orgType: "supplier" } as { orgType: string | null } | null }));
vi.mock("@/server/queries/request-workspace", () => ({ loadRequestWorkspaceContext: async () => ({ active: state.active, entries: [] }) }));

import { GET } from "./route";

const call = async (path: string) => GET(new NextRequest(`http://localhost${path}`));

describe("/b2b forwarding handler", () => {
  it("forwards each business account to the same page of its own module", async () => {
    for (const [orgType, module] of [["supplier", "supplier"], ["manufacturer", "manufacturer"], ["importer", "importer"], ["design_office", "engineer"], ["contractor_company", "contractor"]] as const) {
      state.active = { orgType };
      const res = await call("/b2b/rfqs/7?view=sent");
      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe(`http://localhost/${module}/rfqs/7?view=sent`);
    }
  });
  it("sends a Showroom's /b2b root to its Home and a module to /showroom", async () => {
    state.active = { orgType: "showroom_dealer" };
    expect((await call("/b2b")).headers.get("location")).toBe("http://localhost/showroom/home");
    expect((await call("/b2b/reports")).headers.get("location")).toBe("http://localhost/showroom/reports");
  });
  it("answers 404 where the account has no such page, and /home with no workspace", async () => {
    state.active = { orgType: "showroom_dealer" };
    expect((await call("/b2b/nothing-here")).status).toBe(404);
    state.active = null;
    expect((await call("/b2b/rfqs")).headers.get("location")).toBe("http://localhost/home");
  });
});
