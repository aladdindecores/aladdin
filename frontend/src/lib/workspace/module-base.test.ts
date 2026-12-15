import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ orgType: null as string | null }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/queries/request-workspace", () => ({ loadRequestWorkspaceContext: async () => ({ active: state.orgType === null ? null : { orgType: state.orgType }, entries: [] }) }));

describe("moduleBase", () => {
  it("is the module of the caller's business account", async () => {
    const { moduleBase } = await vi.importActual<typeof import("./module-base")>("./module-base");
    for (const [orgType, base] of [["showroom_dealer", "/showroom"], ["supplier", "/supplier"], ["manufacturer", "/manufacturer"], ["importer", "/importer"], ["design_office", "/engineer"], ["contractor_company", "/contractor"]] as const) {
      state.orgType = orgType;
      expect(await moduleBase()).toBe(base);
    }
  });
  it("falls back to the forwarding address for a caller with no business", async () => {
    const { moduleBase } = await vi.importActual<typeof import("./module-base")>("./module-base");
    state.orgType = null;
    expect(await moduleBase()).toBe("/b2b");
  });
});
