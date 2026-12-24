import type { Metadata } from "next";
import { cookies } from "next/headers";
import { BrandSurface, loadBrandVisitor } from "@/features/landing/brand/brand-surface";
import { landingMessages } from "@/features/landing/preview/landing-messages";
import { plansCopy } from "@/features/plans/copy";
import { PlansPage } from "@/features/plans/plans-page";
import { directionFor, LOCALE_COOKIE, resolveLocale } from "@/lib/i18n/config";
import { I18nMessagesProvider } from "@/lib/i18n/context";
import { loadPublishedPlans } from "@/server/queries/plans";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: plansCopy(resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value)).heading };
}

/** The public subscription plans page, in the landing page's header, footer and colours. */
export default async function PlansRoute() {
  const visitor = await loadBrandVisitor();
  const { locale, signedIn } = visitor;
  return (
    <I18nMessagesProvider locale={locale} dir={directionFor(locale)} messages={landingMessages(locale)}>
      <BrandSurface visitor={visitor}>
        <PlansPage doc={await loadPublishedPlans()} locale={locale} signedIn={signedIn} />
      </BrandSurface>
    </I18nMessagesProvider>
  );
}
