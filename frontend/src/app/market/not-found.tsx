import Link from "next/link";
import { cookies } from "next/headers";
import { loadMarketFrame } from "@/features/marketplace/home/market-frame";
import styles from "@/features/marketplace/marketplace-cart.module.css";
import { MarketplaceShell } from "@/features/marketplace/marketplace-shell";
import { isMarketplacePreviewEnabled } from "@/lib/env";
import { LOCALE_COOKIE, directionFor, resolveLocale } from "@/lib/i18n/config";
import { landingMessages } from "@/features/landing/preview/landing-messages";
import { I18nMessagesProvider } from "@/lib/i18n/context";

const copy = {
  ar: { title: "الصفحة دي مش موجودة", body: "المنتج أو الطلب اللي بتدور عليه مش متاح. ممكن يكون الرابط قديم أو المنتج اتشال من السوق.", back: "ارجع للسوق" },
  en: { title: "This page does not exist", body: "The product or order you are looking for is not available. The link may be old, or the product was removed from the Marketplace.", back: "Back to the Marketplace" },
} as const;

// The root not-found (app/not-found.tsx) renders this page, and Next preloads that tree's client code on EVERY page, the Landing
// included. The full-catalog `I18nProvider` here shipped the whole Arabic and English catalog (about 600 KB, 41% of the Landing's
// JavaScript) to every visitor. The storefront frame reads only `nav` and `onboarding.accountType`, the slice the Landing already uses.

/** `notFound()` anywhere under `/market`: the same answer, inside the storefront and in the visitor's language. */
export default async function MarketplaceNotFound() {
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const t = copy[locale];
  const message = (
    <section className={styles.empty}>
      <h1 data-plain="">{t.title}</h1>
      <p>{t.body}</p>
      <Link href="/market" className={styles.primary}>{t.back}</Link>
    </section>
  );
  // A closed Marketplace reads no catalog, so there is no storefront frame to build.
  if (!isMarketplacePreviewEnabled()) return <main className="p-lg">{message}</main>;
  const frame = await loadMarketFrame(locale);
  return (
    <I18nMessagesProvider locale={locale} dir={directionFor(locale)} messages={landingMessages(locale)}>
      <MarketplaceShell {...frame}>
        <div className={styles.page}>{message}</div>
      </MarketplaceShell>
    </I18nMessagesProvider>
  );
}
