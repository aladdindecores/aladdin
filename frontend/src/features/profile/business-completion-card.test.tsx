import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithI18n } from "@/test/render";

const state = vi.hoisted(() => ({ completion: null as null | { percent: number; missing: string[] } }));
vi.mock("@/server/queries/profile-identity", () => ({ loadMyProfileCompletion: async () => state.completion }));
vi.mock("@/lib/workspace/module-base", () => ({ moduleBase: async () => "/supplier" }));

import { BusinessCompletionCard } from "./business-completion-card";

const show = async (locale: "en" | "ar" = "en") => renderWithI18n(<>{await BusinessCompletionCard()}</>, locale);

describe("BusinessCompletionCard", () => {
  beforeEach(() => { state.completion = null; });

  it("shows the database percentage and names the mobile number to confirm, under the business's own URLs", async () => {
    state.completion = { percent: 60, missing: ["business_phone", "business_logo"] };
    await show();
    expect(screen.getByTestId("complete-profile-percent")).toHaveTextContent("60% complete");
    const phone = screen.getByRole("link", { name: "Confirm your mobile number" });
    expect(phone).toHaveAttribute("href", "/supplier/profile");
    expect(screen.getByRole("link", { name: "Add your logo" })).toHaveAttribute("href", "/supplier/profile");
  });

  it("sends the address item to the business's own addresses page", async () => {
    state.completion = { percent: 80, missing: ["business_address"] };
    await show();
    expect(screen.getByRole("link", { name: "Add the main branch address and who receives orders" })).toHaveAttribute("href", "/supplier/addresses");
  });

  it("says so in Arabic", async () => {
    state.completion = { percent: 80, missing: ["business_phone"] };
    await show("ar");
    expect(screen.getByRole("link", { name: "أكّد رقم موبايلك" })).toBeInTheDocument();
  });

  it("is absent at 100, when the read failed, and for a formula that is not a business's", async () => {
    state.completion = { percent: 100, missing: [] };
    expect((await show()).container.firstChild).toBeNull();
    state.completion = null;
    expect((await show()).container.firstChild).toBeNull();
    state.completion = { percent: 40, missing: ["avatar", "phone"] };
    expect((await show()).container.firstChild).toBeNull();
  });
});
