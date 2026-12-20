import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ base: "/supplier", viewAs: false }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); },
  notFound: () => { throw new Error("NOT_FOUND"); },
}));
vi.mock("next/headers", () => ({ headers: async () => ({ get: () => "view.example" }), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/env/view-as", () => ({ isViewAsHost: () => state.viewAs }));
vi.mock("@/server/queries/registration", () => ({ getRegistrationState: async () => "access_ready", hasAppAccess: () => true }));
vi.mock("@/lib/workspace/account-base", () => ({ accountBase: async () => state.base }));
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => ({}) }));
vi.mock("@/server/queries/personal-home", () => ({ loadPersonalHome: vi.fn() }));

import ProfileHubPage from "./page";
import { loadPersonalHome } from "@/server/queries/personal-home";

beforeEach(() => { state.base = "/supplier"; state.viewAs = false; });

describe("/home/profile", () => {
  it("does not exist for a business account", async () => {
    await expect(ProfileHubPage()).rejects.toThrow("NOT_FOUND");
    expect(loadPersonalHome).not.toHaveBeenCalled();
  });

  // the Admin's View-As address sends every refused page here: a showroom's view must land somewhere that renders
  it("sends an Admin's view of a showroom to the showroom settings", async () => {
    state.base = "/showroom";
    state.viewAs = true;
    await expect(ProfileHubPage()).rejects.toThrow("REDIRECT /showroom/settings");
  });
});
