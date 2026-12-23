import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ registration: "access_ready", entries: [] as unknown[] }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));
vi.mock("@/server/queries/registration", () => ({
  getRegistrationState: async () => state.registration,
  hasAppAccess: (s: string) => s === "access_ready",
}));
vi.mock("@/server/queries/workspace", () => ({ getWorkspaces: async () => ({ entries: state.entries }) }));

import Page from "./page";

const business = (orgType: string) => ({ kind: "business", organizationId: "o1", name: "Nile", orgType, relationship: "owner" });

beforeEach(() => {
  state.registration = "access_ready";
  state.entries = [];
});

describe("/business/applications (retired)", () => {
  it("opens the business account's verification page", async () => {
    state.entries = [business("showroom_dealer")];
    await expect(Page()).rejects.toThrow("redirect:/showroom/verification");
    state.entries = [business("supplier")];
    await expect(Page()).rejects.toThrow("redirect:/supplier/verification");
  });

  it("opens business creation for an account that has no business", async () => {
    await expect(Page()).rejects.toThrow("redirect:/business/new");
  });

  it("asks a visitor to sign in", async () => {
    state.registration = "unverified";
    await expect(Page()).rejects.toThrow("redirect:/auth/sign-in");
  });
});
