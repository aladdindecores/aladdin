import type { Metadata } from "next";
import { cookies } from "next/headers";
import { contactCopy } from "@/features/contact/copy";
import { ContactPage } from "@/features/contact/contact-page";
import { BrandSurface, loadBrandVisitor } from "@/features/landing/brand/brand-surface";
import { landingMessages } from "@/features/landing/preview/landing-messages";
import { directionFor, LOCALE_COOKIE, resolveLocale } from "@/lib/i18n/config";
import { I18nMessagesProvider } from "@/lib/i18n/context";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: contactCopy(resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value)).metaTitle };
}

/** Public contact page. Lost access to an account stays on /auth/support. */
export default async function ContactRoute() {
  const visitor = await loadBrandVisitor();
  return (
    <I18nMessagesProvider locale={visitor.locale} dir={directionFor(visitor.locale)} messages={landingMessages(visitor.locale)}>
      <BrandSurface visitor={visitor}>
        <ContactPage locale={visitor.locale} />
      </BrandSurface>
    </I18nMessagesProvider>
  );
}
