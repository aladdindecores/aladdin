import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithI18n } from "@/test/render";
import type { MyIdentity } from "@/server/queries/profile-identity";

vi.mock("@/server/actions/profile-identity", () => ({ changeLoginPhoneAction: vi.fn(), setDisplayNameAction: vi.fn(), setPhoneAction: vi.fn() }));
vi.mock("./avatar-field", () => ({ AvatarField: () => <p data-testid="avatar" /> }));
vi.mock("./secondary-phone", () => ({ SecondaryPhoneSection: () => <p data-testid="secondary" /> }));

import { IdentityCard } from "./identity-card";

const IDENTITY = {
  displayName: "Nile", displayNameConfirmed: true, avatarUrl: null, phoneCountryIso2: "EG", phoneNational: "1012345678",
  phoneIsLoginKey: true, phoneLogin: false, secondaryPhone: null,
} as unknown as MyIdentity;

// A business account's name and picture are the business's; how its owner signs in stays editable.
describe("IdentityCard, sign-in only", () => {
  const card = (patch: Partial<MyIdentity> = {}) => renderWithI18n(<IdentityCard identity={{ ...IDENTITY, ...patch }} signInOnly />, "en");

  it("keeps the sign-in number and the secondary phone, without name or picture", () => {
    const { container } = card();
    expect(container.querySelector("#phone")).not.toBeNull();
    expect(screen.getByTestId("secondary")).toBeInTheDocument();
    expect(container.querySelector("#display-name")).toBeNull();
    expect(screen.queryByTestId("avatar")).toBeNull();
  });

  it("links to the sign-in e-mail change under the account type's address", () => {
    const { container } = renderWithI18n(<IdentityCard identity={{ ...IDENTITY, phoneIsLoginKey: false }} signInOnly emailHref="/supplier/settings/email" />, "en");
    expect(screen.getByRole("link", { name: "Change sign-in email" })).toHaveAttribute("href", "/supplier/settings/email");
    expect(container.querySelector("#display-name")).toBeNull();
  });

  it("offers no e-mail change to an account that signs in with its phone", () => {
    renderWithI18n(<IdentityCard identity={IDENTITY} signInOnly emailHref="/supplier/settings/email" />, "en");
    expect(screen.queryByRole("link", { name: "Change sign-in email" })).toBeNull();
  });

  it("draws no divider above whichever section comes first", () => {
    card();
    expect(screen.getByTestId("identity-card")).toHaveClass("[&>*:first-child]:border-t-0", "[&>*:first-child]:pt-0");
  });

  it("offers no second business number when the phone is not the sign-in key", () => {
    const { container } = card({ phoneIsLoginKey: false });
    expect(container.querySelector("#phone")).toBeNull();
    expect(screen.getByTestId("secondary")).toBeInTheDocument();
  });
});
