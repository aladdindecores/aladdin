import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithI18n } from "@/test/render";
import { createTranslator } from "@/lib/i18n/translate";

vi.mock("@/server/actions/auth", () => ({ signOut: async () => {} }));
vi.mock("@/features/settings/identity-card", () => ({ IdentityCard: () => <div data-testid="identity-stub" /> }));
vi.mock("@/features/profile/complete-profile-card", () => ({ CompleteProfileCard: () => <div data-testid="completion-stub" /> }));
vi.mock("@/components/layout/switchers", () => ({ LanguageSwitch: () => <div />, ThemeSwitch: () => <div /> }));

import { ConsumerSettings, resolveConsumerSection } from "./consumer-settings";

const t = createTranslator("en");
const base = { locale: "en" as const, t, identity: null, completion: null, signInEmail: "a***@x.com", signInMethod: "email_code" as const, theme: "light" as const };

describe("ConsumerSettings: the showroom settings layout for a personal account", () => {
  it("shows the section list and the account section by default", () => {
    renderWithI18n(<ConsumerSettings {...base} />);
    for (const key of ["account", "appearance", "support"]) expect(screen.getByTestId(`settings-nav-${key}`)).toBeTruthy();
    expect(screen.getByTestId("settings-section-account")).toBeTruthy();
    expect(screen.getByTestId("settings-nav-account").getAttribute("aria-current")).toBe("page");
  });

  it("shows only the requested section", () => {
    renderWithI18n(<ConsumerSettings {...base} section="appearance" />);
    expect(screen.getByTestId("settings-section-appearance")).toBeTruthy();
    expect(screen.queryByTestId("settings-section-account")).toBeNull();
  });

  it("falls back to the first section for an unknown one", () => {
    expect(resolveConsumerSection("nope")).toBe("account");
    expect(resolveConsumerSection(undefined)).toBe("account");
  });
});
