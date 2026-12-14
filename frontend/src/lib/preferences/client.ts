import { LOCALE_COOKIE } from "@/lib/i18n/config";
import { isLocale } from "@/lib/i18n/locales";
import { THEME_COOKIE, resolveThemePreference } from "@/lib/theme/config";

/**
 * The language and theme cookies, written in the browser.
 *
 * They used to be written by Server Actions (`server/actions/preferences.ts`). A Server Action that sets a cookie makes Next rebuild the
 * current route on the server and send it back with the response, which on a dynamic page (/home, /b2b) meant every query ran again just to
 * flip a colour or a language. Neither cookie is secret or httpOnly and the server reads them on the next request exactly as before, so the
 * browser writes them directly and nothing is re-rendered unless the caller reloads on purpose (the language switch does).
 */
const ONE_YEAR = 60 * 60 * 24 * 365;

function write(name: string, value: string) {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${ONE_YEAR}; samesite=lax${window.location.protocol === "https:" ? "; secure" : ""}`;
}

/** Persist the UI language (same cookie and values as the server action it replaces). */
export async function setLocale(locale: string): Promise<void> {
  if (isLocale(locale)) write(LOCALE_COOKIE, locale);
}

/** Persist the theme preference; anything unrecognised becomes `system`, never a hard light. */
export async function setTheme(theme: string): Promise<void> {
  write(THEME_COOKIE, resolveThemePreference(theme));
}
