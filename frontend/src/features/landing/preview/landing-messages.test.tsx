import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { I18nMessagesProvider } from "@/lib/i18n/context";
import { directionFor } from "@/lib/i18n/config";
import type { Locale } from "@/lib/i18n/locales";
import { landingMessages } from "./landing-messages";
import { LandingHeader } from "./landing-header";
import { REGISTRATION_CHOICE_ORDER } from "@/lib/onboarding/account-types";

// The language switch calls a Server Action module; the landing render never invokes it.
vi.mock("@/lib/preferences/client", () => ({ setLocale: vi.fn(), setTheme: vi.fn() }));

describe("Landing page message slice: header account-type menu", () => {
  it.each<Locale>(["en", "ar"])("names every account type in %s (no raw catalog keys)", (locale) => {
    render(
      <I18nMessagesProvider locale={locale} dir={directionFor(locale)} messages={landingMessages(locale)}>
        <LandingHeader />
      </I18nMessagesProvider>,
    );
    fireEvent.click(screen.getByRole("button", { expanded: false, name: /create account|إنشاء حساب/i }));
    const menu = document.getElementById("register-menu")!;
    expect(menu.textContent).not.toMatch(/onboarding\./);
    expect(within(menu).getAllByRole("listitem")).toHaveLength(REGISTRATION_CHOICE_ORDER.length);
  });

  it("carries only onboarding.accountType, not the whole onboarding namespace", () => {
    expect(Object.keys(landingMessages("ar").onboarding)).toEqual(["accountType"]);
  });
});
