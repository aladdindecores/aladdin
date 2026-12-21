import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ base: "/showroom" }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); } }));
vi.mock("@/lib/workspace/module-base", () => ({ moduleBase: async () => state.base }));
vi.mock("@/features/organization/business-addresses-page", () => ({ default: () => "addresses" }));

import Page from "./addresses/page";

describe("/showroom/addresses", () => {
  it("sends another account type to its own module", async () => {
    state.base = "/supplier";
    await expect(Page({})).rejects.toThrow("REDIRECT /supplier/addresses");
  });
  it("is the showroom's own page", async () => {
    state.base = "/showroom";
    await expect(Page({})).resolves.toBeTruthy();
  });
});
