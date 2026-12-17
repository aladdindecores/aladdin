import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithI18n } from "@/test/render";

const setName = vi.fn(async () => ({ ok: true as const }));
const setGender = vi.fn(async () => ({ ok: true as const }));
const setBirth = vi.fn(async () => ({ ok: true as const }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/server/actions/profile-identity", () => ({
  setNamePartsAction: (...a: unknown[]) => setName(...(a as [])),
  setNationalityAction: vi.fn(async () => ({ ok: true })),
  setBirthDateAction: (...a: unknown[]) => setBirth(...(a as [])),
  setGenderAction: (...a: unknown[]) => setGender(...(a as [])),
  setPhoneAction: vi.fn(async () => ({ ok: true })),
  changeLoginPhoneAction: vi.fn(async () => ({ ok: true })),
}));
vi.mock("@/features/settings/avatar-field", () => ({ AvatarField: () => <div /> }));
vi.mock("@/features/settings/secondary-phone", () => ({ SecondaryPhoneSection: () => <div /> }));
vi.mock("@/features/profile/complete-profile-card", () => ({ CompleteProfileCard: () => <div /> }));
vi.mock("@/components/ui/phone-field", () => ({ PhoneField: () => <div /> }));

import { ConsumerProfile } from "./consumer-profile";

const identity = { displayName: "Hamed", displayNameConfirmed: true, phoneCountryIso2: "EG", phoneNational: "1012345678", phoneE164: "+201012345678", phoneIsLoginKey: false, avatarUrl: null, coverUrl: null, gender: null, firstName: null, lastName: null, nationalityIso2: null, birthDate: null, phoneLogin: false, secondaryPhone: null } as never;

describe("ConsumerProfile (Noon layout)", () => {
  it("keeps UPDATE PROFILE disabled until something changes, then saves only the changed fields", async () => {
    renderWithI18n(<ConsumerProfile identity={identity} signInEmail="h***@x.com" today="2026-12-16" />, "en");
    const button = screen.getByTestId("update-profile") as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Male" }));
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    await waitFor(() => expect(setGender).toHaveBeenCalledTimes(1));
    expect(setName).not.toHaveBeenCalled();
    expect(await screen.findByText("Your profile was updated.")).toBeTruthy();
  });

  it("shows first and last name, birthday and nationality, and saves a changed name through the name-parts action", async () => {
    renderWithI18n(<ConsumerProfile identity={identity} signInEmail="h@x.com" today="2026-12-16" />, "en");
    for (const label of ["First name", "Last name", "Nationality"]) expect(screen.getByLabelText(label)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Last name"), { target: { value: "Mohamed" } });
    fireEvent.click(screen.getByTestId("update-profile"));
    await waitFor(() => expect(setName).toHaveBeenCalledTimes(1));
  });
  it("a saved birthday is shown in the picker and can be changed: the new date is saved, the old one is not locked", async () => {
    renderWithI18n(<ConsumerProfile identity={{ ...(identity as object), birthDate: "1990-05-10" } as never} signInEmail="h@x.com" today="2026-12-16" />, "en");
    const button = screen.getByTestId("update-profile") as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.queryByText(/cannot be changed later/i)).toBeNull();
    fireEvent.click(screen.getByText("10 / 05 / 1990"));
    fireEvent.click(screen.getByRole("button", { name: "12" }));
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    await waitFor(() => expect(setBirth).toHaveBeenCalledTimes(1));
    const sent = (setBirth.mock.calls[0] as unknown as [unknown, FormData])[1];
    expect(sent.get("birthDate")).toBe("1990-05-12");
  });
});
