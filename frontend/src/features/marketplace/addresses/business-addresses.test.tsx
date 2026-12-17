import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithI18n } from "@/test/render";
import { BusinessAddresses, type BranchCardRow, type BusinessAddressItem } from "./business-addresses";

const refresh = vi.fn();
const save = vi.fn();
const del = vi.fn();
vi.mock("./device-location", () => ({ requestDeviceLocation: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/server/actions/business-addresses", () => ({
  saveBusinessAddressAction: (...a: unknown[]) => save(...a),
  deleteBusinessAddressAction: (...a: unknown[]) => del(...a),
  createBranchWithAddressAction: vi.fn(),
  saveBranchWithAddressAction: vi.fn(),
}));
vi.mock("@/server/actions/organization-governance", () => ({ requestBranchVerificationAction: vi.fn(), setBranchActiveAction: vi.fn() }));
vi.mock("@/server/actions/organization-i18n", () => ({ updateBranchI18nAction: vi.fn() }));
vi.mock("@/server/actions/organization-profile", () => ({ setBranchLocationAction: vi.fn() }));
vi.mock("@/server/actions/marketplace-addresses", () => ({ saveBuyerAddressAction: vi.fn() }));

const ORG = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BR1 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const BR2 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const none = { provider: "none" } as const;

function address(over: Partial<BusinessAddressItem> = {}): BusinessAddressItem {
  return {
    id: "11111111-1111-4111-8111-111111111111", branchId: BR1, kind: "home", nickname: null, governorate_key: "cairo", area_key: "maadi", district: null,
    street: "Road 9", building: "4", floor: null, apartment: null, landmark: null, latitude: null, longitude: null, location_source: "manual",
    recipient_first_name: "", recipient_last_name: "", recipient_phone_e164: "", recipient_phone_verified: false, is_default: false,
    created_at: "2026-12-16T10:00:00Z", ...over,
  };
}
function row(id: string, name: string, over: Partial<BranchCardRow> = {}): BranchCardRow {
  return { id, name, nameAr: null, nameEn: name, isActive: true, locationVerified: false, reviewStatus: null, reviewReason: null, hasUnreviewedChanges: false, canManage: true, ...over };
}
const rows = [row(BR1, "Maadi branch"), row(BR2, "Zayed branch")];
const base = { orgId: ORG, mapsConfig: none, orgIsApproved: true } as const;

beforeEach(() => [refresh, save, del].forEach((m) => m.mockReset()));

describe("business addresses (branch cards)", () => {
  it("shows one card per branch, with the edit pencil, verification and deactivate", () => {
    renderWithI18n(<BusinessAddresses {...base} rows={rows} addresses={[address({ branchId: BR1 })]} />, "en");
    expect(screen.getAllByTestId("branch-address-card")).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Edit" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Request verification" }).length).toBeGreaterThan(0);
    expect(screen.queryByText("Main account")).toBeNull();
  });

  it("the pencil opens the names and the address form, with no receiver, default flag or kind choice", () => {
    renderWithI18n(<BusinessAddresses {...base} rows={rows} addresses={[address({ branchId: BR1 })]} />, "en");
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]!);
    expect(screen.getByTestId("address-form")).toBeTruthy();
    expect((document.getElementById("nb-name-en") as HTMLInputElement).value).toBe("Maadi branch");
    expect(document.getElementById("addr-first")).toBeNull();
    expect(document.getElementById("addr-phone-national")).toBeNull();
    expect(document.getElementById("addr-default")).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("offers the sign-up location on a branch that has no address, and opens it prefilled", () => {
    renderWithI18n(<BusinessAddresses {...base} rows={rows} addresses={[]} suggestions={{ [BR1]: { governorate_key: "cairo", area_key: "nasr-city", label: "Nasr City, Cairo" } }} />, "en");
    const link = screen.getByTestId("branch-address-suggestion");
    expect(screen.getByText("Nasr City, Cairo")).toBeTruthy();
    fireEvent.click(link);
    expect(document.getElementById("addr-gov")).toBeTruthy();
  });

  it("Add branch asks for the Arabic and English names together with the address", () => {
    renderWithI18n(<BusinessAddresses {...base} rows={rows} addresses={[]} canAddBranch />, "en");
    fireEvent.click(screen.getByRole("button", { name: "Add branch" }));
    expect(document.getElementById("nb-name-ar")).toBeTruthy();
    expect(document.getElementById("nb-name-en")).toBeTruthy();
    expect(document.getElementById("addr-gov")).toBeTruthy();
    expect(document.getElementById("addr-first")).toBeNull();
  });

  it("shows no action buttons to a member who cannot manage", () => {
    renderWithI18n(<BusinessAddresses {...base} rows={rows.map((r) => ({ ...r, canManage: false }))} addresses={[address({ branchId: BR1 })]} />, "en");
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add branch" })).toBeNull();
    expect(screen.getAllByTestId("branch-address-card")).toHaveLength(2);
  });
});
