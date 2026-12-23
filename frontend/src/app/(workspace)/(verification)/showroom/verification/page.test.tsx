import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ orgType: "showroom_dealer" }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("notFound");
  },
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));
vi.mock("@/server/queries/page-context", () => ({ getPageContext: async () => ({ org: { orgType: state.orgType } }) }));
vi.mock("@/features/showroom-shell/context", () => ({
  requireShowroomContext: async () => ({ supabase: {}, org: { orgType: state.orgType, capabilities: ["org.manage"] } }),
}));
vi.mock("@/features/business-verification/verification-page", () => ({ VerificationPage: () => null }));

import Page from "./page";

describe("/showroom/verification (where the database's notifications link)", () => {
  beforeEach(() => {
    state.orgType = "showroom_dealer";
  });

  it("shows a showroom its own page", async () => {
    await expect(Page()).resolves.toBeTruthy();
  });

  it.each([
    ["supplier", "/supplier/verification"],
    ["manufacturer", "/manufacturer/verification"],
    ["importer", "/importer/verification"],
    ["engineer", "/engineer/verification"],
    ["contractor", "/contractor/verification"],
  ])("passes a %s on to %s", async (orgType, path) => {
    state.orgType = orgType;
    await expect(Page()).rejects.toThrow(`redirect:${path}`);
  });
});
