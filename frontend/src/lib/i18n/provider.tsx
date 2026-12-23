"use client";

import { use, useMemo, type ReactNode } from "react";
import type { Locale } from "./locales";
import { I18nContext } from "./context";

type Translate = typeof import("./translate");
/** A promise carrying its own result, which lets React's `use()` read it without suspending once it has settled. */
type CatalogPromise = Promise<Translate> & { status?: "fulfilled"; value?: Translate };

/**
 * The full bilingual catalog (about 600 KB of script) is loaded with `import()`, not bundled into this module. A module imported
 * statically here lands in the chunk list that Next records for every client module of the same chunk group, and `next/link`
 * is one of them: every page with a link, the public Landing included, then preloaded the catalog it never reads. Behind a dynamic
 * import the catalog is its own chunk, fetched only by routes that mount this provider.
 *
 * The server renders with it already resolved. In the browser the first render suspends until the chunk arrives; the server HTML
 * stays on screen meanwhile. `preloadCatalog` lets tests resolve it up front so their renders stay synchronous.
 */
let pending: CatalogPromise | undefined;

/**
 * Starts the fetch on first use, from a render, never when this module is merely evaluated: Next preloads this module's chunk on
 * pages that do not mount the provider (it shares a chunk list with `next/link`), and an `import()` at module level would pull the
 * catalog in with it.
 */
function loadCatalog(): Promise<Translate> {
  if (pending) return pending;
  const promise: CatalogPromise = import("./translate").then((module) => {
    promise.status = "fulfilled";
    promise.value = module;
    return module;
  });
  return (pending = promise);
}

export function preloadCatalog(): Promise<unknown> {
  return loadCatalog();
}

/**
 * Provides the active locale + `t()` to Client Components. Fed by the server layout.
 *
 * It carries the whole bilingual catalog (loaded as one shared, cached chunk). A page that needs only a few strings should mount
 * `I18nMessagesProvider` from `./context` instead (see the note there).
 */
export function I18nProvider({
  locale,
  dir,
  children,
}: {
  locale: Locale;
  dir: "ltr" | "rtl";
  children: ReactNode;
}) {
  // Always through `use()`: a render that suspended and then skipped it when retried breaks React's hook order
  // (production error #467, seen on any page load where the chunk arrived between the two).
  const catalog = use(loadCatalog());
  const value = useMemo(() => ({ locale, dir, t: catalog.createTranslator(locale) }), [locale, dir, catalog]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
