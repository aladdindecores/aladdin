import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
let branchRow: { address_ar: string | null; address_en: string | null; timezone: string | null };

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/workspace/module-base", () => ({ moduleBase: async () => "/showroom" }));
vi.mock("@/lib/supabase/server", () => ({
  getServerSupabase: async () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: branchRow, error: null }) }) }) }),
    rpc: (...args: unknown[]) => rpc(...args),
  }),
}));

import { saveBranchWithAddressAction } from "./business-addresses";

const ORG = "11111111-1111-4111-8111-111111111111";
const BRANCH = "22222222-2222-4222-8222-222222222222";
const draft = {
  id: "33333333-3333-4333-8333-333333333333", kind: "home", nickname: "", governorate_key: "cairo", area_key: "nasr-city",
  street: "Mostafa El Nahas", building: "60", floor: "6", apartment: "1", landmark: "Metro",
  latitude: null, longitude: null, location_source: "manual",
};
const renameArgs = () => rpc.mock.calls.find((c) => c[0] === "branch_update_i18n")![1] as { p_address_ar: string; p_address_en: string };

describe("saveBranchWithAddressAction and the branch's text address", () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockResolvedValue({ data: {}, error: null });
  });

  it("fills an empty branch text address from the structured one, so an active showroom can save", async () => {
    branchRow = { address_ar: null, address_en: null, timezone: null };
    expect(await saveBranchWithAddressAction(ORG, BRANCH, { nameAr: "الرئيسي", nameEn: "Main" }, draft)).toEqual({ ok: true });
    expect(renameArgs().p_address_ar).toBe("Mostafa El Nahas, 60, 6, 1, Metro, مدينة نصر, القاهرة");
    expect(renameArgs().p_address_en).toBe("");
  });

  it("keeps a stored text address as it is", async () => {
    branchRow = { address_ar: "", address_en: "12 Old Street", timezone: null };
    await saveBranchWithAddressAction(ORG, BRANCH, { nameAr: "", nameEn: "Main" }, draft);
    expect(renameArgs()).toMatchObject({ p_address_ar: "", p_address_en: "12 Old Street" });
  });
});
