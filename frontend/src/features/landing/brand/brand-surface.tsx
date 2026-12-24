import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { isMarketplaceOrderingEnabled, isMarketplacePreviewEnabled } from "@/lib/env/public-flags";
import { directionFor, LOCALE_COOKIE, resolveLocale } from "@/lib/i18n/config";
import type { Locale } from "@/lib/i18n/locales";
import { resolveThemePreference, THEME_COOKIE, type ThemePreference } from "@/lib/theme/config";
import { getSessionIdentity } from "@/server/auth/session";
import { LandingBrandFooter } from "./landing-brand-footer";
import { bukra, hurme } from "./landing-brand-fonts";
import { LandingBrandHeader } from "./landing-brand-header";
import { MobileFooter } from "./landing-brand-mobile";
import { LandingBrandMobileHeader } from "./landing-brand-mobile-header";
import brand from "./landing-brand.module.css";

export type BrandVisitor = { locale: Locale; theme: ThemePreference; signedIn: boolean; showCart: boolean };

/** What the landing header needs to know about the visitor, read from the request. */
export async function loadBrandVisitor(): Promise<BrandVisitor> {
  const store = await cookies();
  return {
    locale: resolveLocale(store.get(LOCALE_COOKIE)?.value),
    theme: resolveThemePreference(store.get(THEME_COOKIE)?.value),
    signedIn: (await getSessionIdentity()) !== null,
    showCart: isMarketplacePreviewEnabled() && isMarketplaceOrderingEnabled(),
  };
}

/** The landing page's pinned header, footer and colours around another public page (/plans, /legal/*, /contact). Needs an i18n provider above it. */
export function BrandSurface({ visitor: { locale, theme, signedIn, showCart }, children }: { visitor: BrandVisitor; children: ReactNode }) {
  return (
    <div id="top" data-landing-surface="" lang={locale} dir={directionFor(locale)} className={`${brand.page} ${brand.themed} ${hurme.variable} ${bukra.variable}`}>
      <div className={`${brand.onlyDesktop} ${brand.stickyBar}`} data-site-bar>
        <LandingBrandHeader showCart={showCart} signedIn={signedIn} theme={theme} homeHref="/" />
      </div>
      <div className={`${brand.onlyMobile} ${brand.stickyBar}`} data-site-bar>
        <div className={brand.mBar}><LandingBrandMobileHeader showCart={showCart} signedIn={signedIn} locale={locale} theme={theme} homeHref="/" /></div>
      </div>
      {children}
      <div className={brand.onlyDesktop}><LandingBrandFooter locale={locale} homeHref="/" /></div>
      <div className={brand.onlyMobile}><MobileFooter locale={locale} homeHref="/" /></div>
    </div>
  );
}
