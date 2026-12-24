import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ orgType: "showroom_dealer" as string, path: "/showroom/my-products" }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-aladdin-path": state.path }) }));
vi.mock("@/server/queries/registration", () => ({ getRegistrationState: async () => "active", hasAppAccess: () => true }));
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => ({}) }));
vi.mock("@/server/queries/request-workspace", () => ({
  loadRequestWorkspaceContext: async () => ({ active: { organizationId: "o", orgType: state.orgType, capabilities: [] }, entries: [] }),
}));

const { requireShowroomContext, requireProductOwnerContext } = await import("./context");

beforeEach(() => {
  state.path = "/showroom/my-products";
});

describe("requireShowroomContext", () => {
  it("admits a Showroom", async () => {
    state.orgType = "showroom_dealer";
    await expect(requireShowroomContext()).resolves.toMatchObject({ org: { orgType: "showroom_dealer" } });
  });

  it.each([
    ["supplier", "/supplier/my-products"],
    ["manufacturer", "/manufacturer/my-products"],
    ["importer", "/importer/my-products"],
    ["engineer", "/engineer/my-products"],
    ["contractor", "/contractor"],
  ])("sends a %s from the old link to %s", async (type, target) => {
    state.orgType = type;
    await expect(requireShowroomContext()).rejects.toThrow(`redirect:${target}`);
  });
});

describe("requireProductOwnerContext", () => {
  it.each(["showroom_dealer", "supplier", "manufacturer", "importer", "engineer"])("admits a %s", async (type) => {
    state.orgType = type;
    await expect(requireProductOwnerContext()).resolves.toMatchObject({ org: { orgType: type } });
  });

  it("sends a contractor to its module", async () => {
    state.orgType = "contractor";
    await expect(requireProductOwnerContext()).rejects.toThrow("redirect:/contractor");
  });
});
