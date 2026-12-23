import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ persona: "engineer" }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => ({}) }));
vi.mock("@/server/queries/registration", () => ({ getRegistrationState: async () => "active", hasAppAccess: () => true }));
vi.mock("@/server/queries/personal-home", () => ({ loadPersonalHome: async () => ({ persona: state.persona }) }));
vi.mock("@/features/engineer/links", () => ({ isEngineer: (a: { persona: string }) => a.persona === "engineer" }));
vi.mock("@/server/queries/directory", () => ({}));
vi.mock("@/server/queries/purchase-requests", () => ({}));
vi.mock("@/server/queries/portfolio", () => ({}));
vi.mock("@/server/queries/profile-identity", () => ({}));
vi.mock("@/server/actions/professional-assets", () => ({}));
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: <T,>(fn: T) => fn }));

import { requireEngineer } from "./engineer";

describe("requireEngineer", () => {
  beforeEach(() => {
    state.persona = "engineer";
  });

  it("lets any engineer, a business owner included, reach their saved ideas and requests", async () => {
    await expect(requireEngineer()).resolves.toMatchObject({ account: { persona: "engineer" } });
  });

  it("still sends anyone who is not an engineer away", async () => {
    state.persona = "sales";
    await expect(requireEngineer()).rejects.toThrow("redirect:/home");
  });
});
