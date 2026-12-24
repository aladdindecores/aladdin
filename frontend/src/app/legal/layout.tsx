import type { ReactNode } from "react";
import { BrandSurface, loadBrandVisitor } from "@/features/landing/brand/brand-surface";
import { directionFor } from "@/lib/i18n/config";
import { I18nProvider } from "@/lib/i18n/provider";

/** Public legal-content routes (Terms, Privacy, Data deletion, Refunds): locale-aware, no auth required, in the landing's header and footer. */
export default async function LegalLayout({ children }: { children: ReactNode }) {
  const visitor = await loadBrandVisitor();
  return (
    <I18nProvider locale={visitor.locale} dir={directionFor(visitor.locale)}>
      <BrandSurface visitor={visitor}>{children}</BrandSurface>
    </I18nProvider>
  );
}
