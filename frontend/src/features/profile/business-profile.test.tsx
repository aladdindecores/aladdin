import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { renderWithI18n } from "@/test/render";
import type { BusinessAccount } from "@/server/queries/business-account";

const save = vi.hoisted(() => ({
  name: vi.fn(async (..._a: unknown[]) => ({ ok: true })),
  phone: vi.fn(async (..._a: unknown[]) => ({ ok: true })),
  email: vi.fn(async (..._a: unknown[]) => ({ ok: true })),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/server/actions/business-profile", () => ({
  saveBusinessNameAction: (v: unknown) => save.name(v),
  saveBusinessPhoneAction: (v: unknown) => save.phone(v),
  saveBusinessEmailAction: (v: unknown) => save.email(v),
}));
vi.mock("@/server/actions/phone-verification", () => ({
  startBusinessPhoneVerification: vi.fn(async () => ({ status: "unavailable" })),
  verifyBusinessPhone: vi.fn(),
  startPrimaryPhoneVerification: vi.fn(),
  verifyPrimaryPhone: vi.fn(),
  startExtraPhoneVerification: vi.fn(),
  verifyExtraPhone: vi.fn(),
}));
vi.mock("@/features/organization/organization-image-field", () => ({ OrganizationImageField: () => <p data-testid="logo" /> }));

import { BusinessProfile } from "./business-profile";

const ACCOUNT: BusinessAccount = {
  orgId: "org-1", name: "Nile", nameAr: null, nameEn: "Nile", logoUrl: null,
  contactPhone: "+201012345678", phoneVerified: false, email: "shop@b.test", nameLocked: false,
  contact: { whatsapp: null, email: null, showPhone: false, showWhatsapp: false, showEmail: false },
};
const show = (patch: Partial<BusinessAccount> = {}) =>
  renderWithI18n(<BusinessProfile account={{ ...ACCOUNT, ...patch }} settingsHref="/supplier/settings" />, "en");
const update = () => screen.getByTestId("update-profile");
const arName = () => screen.getByLabelText("Business name (Arabic)") as HTMLInputElement;
const enName = () => screen.getByLabelText("Business name (English)") as HTMLInputElement;

beforeEach(() => vi.clearAllMocks());

describe("BusinessProfile", () => {
  it("shows one business, with both names and no personal fields", () => {
    show();
    expect(screen.getByRole("heading", { name: "Business information" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Contact information" })).toBeInTheDocument();
    expect(enName().value).toBe("Nile");
    expect(arName().value).toBe("");
    expect(arName()).toHaveAttribute("dir", "rtl");
    expect(screen.getByTestId("logo")).toBeInTheDocument();
    for (const personal of [/birthday/i, /gender/i, /nationality/i]) expect(screen.queryByText(personal)).toBeNull();
    expect(screen.getByLabelText("Email")).not.toHaveAttribute("readonly");
  });

  it("says whether the number is confirmed", () => {
    show().unmount();
    show({ phoneVerified: true });
    expect(screen.getByText("Confirmed")).toBeInTheDocument();
    expect(screen.queryByText("Not confirmed")).toBeNull();
  });

  it("offers the code for a number that is not confirmed, and nothing for a confirmed one", () => {
    const first = show();
    expect(screen.getByRole("button", { name: /send/i })).toBeInTheDocument();
    first.unmount();
    show({ phoneVerified: true });
    expect(screen.queryByRole("button", { name: /send/i })).toBeNull();
  });

  it("offers no code without a number", () => {
    show({ contactPhone: null });
    expect(screen.queryByRole("button", { name: /send/i })).toBeNull();
  });

  it("saves only what changed", async () => {
    show();
    expect(update()).toBeDisabled();
    fireEvent.change(arName(), { target: { value: "النيل" } });
    await act(async () => { fireEvent.click(update()); });
    expect(save.name).toHaveBeenCalledWith({ ar: "النيل", en: "Nile" });
    expect(save.email).not.toHaveBeenCalled();
    expect(save.phone).not.toHaveBeenCalled();
  });

  it("edits the business contact e-mail", async () => {
    show();
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "sales@b.test" } });
    await act(async () => { fireEvent.click(update()); });
    expect(save.email).toHaveBeenCalledWith("sales@b.test");
    expect(save.name).not.toHaveBeenCalled();
  });

  it("locks a verified business's names and points to the review request", () => {
    show({ nameLocked: true });
    expect(arName()).toHaveAttribute("readonly");
    expect(enName()).toHaveAttribute("readonly");
    expect(screen.getByRole("link", { name: /review/i })).toHaveAttribute("href", "/supplier/settings");
  });
});
