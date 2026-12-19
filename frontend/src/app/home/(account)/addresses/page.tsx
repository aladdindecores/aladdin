import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { AddressesView } from "@/features/marketplace/addresses/addresses-view";
import { isMarketplaceOrderingEnabled, isMarketplacePreviewEnabled } from "@/lib/env";
import { readMapsConfig } from "@/lib/env/maps";
import { LOCALE_COOKIE, resolveLocale } from "@/lib/i18n/config";
import { createTranslator } from "@/lib/i18n/translate";
import { CITIES_BY_GOVERNORATE, GOVERNORATE_OPTIONS } from "@/lib/installer/location-data";
import { loadPersonalHome } from "@/server/queries/personal-home";
import { loadAccountBasics } from "@/server/queries/account-basics";
import { getServerSupabase } from "@/lib/supabase/server";
import { loadBuyerAddresses } from "@/server/queries/marketplace-addresses";
import { accountBase } from "@/lib/workspace/account-base";
import { getRegistrationState, hasAppAccess } from "@/server/queries/registration";

export const dynamic = "force-dynamic";
export const metadata = { title: "My addresses | Aladdin", robots: { index: false, follow: false } };

/**
 * `/home/addresses` — the buyer's saved delivery addresses (Marketplace PR 10), inside the account frame (the layout above carries the
 * account menu). Person-level: no organization. It follows the Marketplace release flag (closed Marketplace = no page) and offers no way to order:
 * saving an address is the only thing it does, and checkout stays behind the ordering flag. A buyer who came from checkout
 * (`?from=checkout`, the only value honoured: the target is fixed, never read from the URL) also gets a way back to it.
 */
export default async function AddressesSettingsPage({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  if (!isMarketplacePreviewEnabled()) notFound();
  const state = await getRegistrationState();
  if (state === "unverified") redirect("/auth/sign-in");
  if (!hasAppAccess(state)) redirect("/onboarding");
  // A business account's addresses are its branches, under its own URL. Its checkout still comes here until plan 1B.
  const from = (await searchParams).from;
  if (from !== "checkout" && (await accountBase()) !== "/home") notFound();

  const store = await cookies();
  const locale = resolveLocale(store.get(LOCALE_COOKIE)?.value);
  const t = createTranslator(locale);
  const data = await loadBuyerAddresses();
  const ar = locale === "ar";
  // the location given at onboarding (governorate and general city), offered as the start of a first address. The sign-up basics
  // step is where it is saved today; the older individual-onboarding answer is the fallback.
  const basics = await loadAccountBasics(await getServerSupabase()).catch(() => null);
  const consumer = (await loadPersonalHome())?.consumer;
  const govKey = (basics?.governorate ?? consumer?.governorate ?? "").replace(/_/g, "-");
  const gov = GOVERNORATE_OPTIONS.find((g) => g.value === govKey);
  const cityKey = (basics?.city ?? (basics?.governorate ? null : consumer?.city) ?? "").replace(/_/g, "-");
  const city = gov ? CITIES_BY_GOVERNORATE[gov.value]?.find((c) => c.value === cityKey) : undefined;
  const suggestion = gov ? { governorate_key: gov.value, area_key: city?.value ?? "", label: [city, gov].filter(Boolean).map((x) => (ar ? x!.ar : x!.en)).join(ar ? "، " : ", ") } : null;
  const fromCheckout = from === "checkout" && isMarketplaceOrderingEnabled();

  return (
    <div className="flex min-w-0 flex-col gap-lg" data-testid="addresses-settings">
      <div className="flex flex-col gap-1">
        {fromCheckout ? (
          <Link href="/market/checkout" className="text-label font-medium text-accent hover:underline">
            {t("buyerAddresses.page.backToCheckout")}
          </Link>
        ) : null}
        <h1 className="text-headline text-fg">{ar ? "العناوين" : "Addresses"}</h1>
        <p className="text-body text-fg-secondary">{ar ? "أدر عناوينك المحفوظة لإتمام طلباتك بسرعة وسهولة" : "Manage your saved addresses for fast and easy checkout"}</p>
      </div>
      {data ? (
        <AddressesView addresses={data.addresses} accountPhone={data.accountPhone} mapsConfig={readMapsConfig()} suggestion={suggestion} />
      ) : (
        <p className="text-body text-fg-secondary" role="alert">{t("buyerAddresses.page.unavailable")}</p>
      )}
    </div>
  );
}
