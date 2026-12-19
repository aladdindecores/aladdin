import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); },
  notFound: () => { throw new Error("NOT_FOUND"); },
}));
vi.mock("@/server/queries/registration", () => ({ getRegistrationState: async () => "access_ready", hasAppAccess: () => true }));
vi.mock("@/lib/workspace/account-base", () => ({ accountBase: async () => "/supplier" }));
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => ({}) }));
vi.mock("@/server/queries/personal-home", () => ({ loadPersonalHome: vi.fn() }));

import ProfileHubPage from "./page";
import { loadPersonalHome } from "@/server/queries/personal-home";

describe("/home/profile", () => {
  it("does not exist for a business account", async () => {
    await expect(ProfileHubPage()).rejects.toThrow("NOT_FOUND");
    expect(loadPersonalHome).not.toHaveBeenCalled();
  });
});
