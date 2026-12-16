import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ orgType: "showroom_dealer" as string | null, path: null as string | null }));
vi.mock("next/headers", () => ({ headers: async () => ({ get: (n: string) => (n === "x-aladdin-path" ? state.path : null) }) }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`REDIRECT:${to}`); } }));
vi.mock("@/server/queries/request-workspace", () => ({ loadRequestWorkspaceContext: async () => ({ active: { orgType: state.orgType }, entries: [] }) }));

import B2BTemplate from "./template";

describe("/b2b template", () => {
  it("sends a showroom dealer from the /b2b address of its module to /showroom", async () => {
    state.orgType = "showroom_dealer";
    state.path = "/b2b/rfqs/new";
    await expect(B2BTemplate({ children: null })).rejects.toThrow("REDIRECT:/showroom/rfqs/new");
  });
  it("leaves a showroom dealer alone on a page with no /showroom address", async () => {
    state.orgType = "showroom_dealer";
    state.path = "/b2b/buyers";
    await expect(B2BTemplate({ children: null })).resolves.toBeTruthy();
  });
  it("never redirects another account type", async () => {
    state.orgType = "design_office";
    state.path = "/b2b/rfqs";
    await expect(B2BTemplate({ children: null })).resolves.toBeTruthy();
  });
  it("sends a supplier from any /b2b address, the dashboard included, to /supplier", async () => {
    state.orgType = "supplier";
    state.path = "/b2b";
    await expect(B2BTemplate({ children: null })).rejects.toThrow("REDIRECT:/supplier");
    state.path = "/b2b/buyers?x=1";
    await expect(B2BTemplate({ children: null })).rejects.toThrow("REDIRECT:/supplier/buyers?x=1");
    state.orgType = "importer";
    await expect(B2BTemplate({ children: null })).rejects.toThrow("REDIRECT:/importer/buyers?x=1");
    state.orgType = "manufacturer";
    await expect(B2BTemplate({ children: null })).rejects.toThrow("REDIRECT:/manufacturer/buyers?x=1");
  });
});
