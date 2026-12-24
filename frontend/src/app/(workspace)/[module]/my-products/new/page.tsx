import { ButtonLink } from "@/components/ui/controls";
import media from "@/features/marketplace/seller/product-media.module.css";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { LOCALE_COOKIE, resolveLocale } from "@/lib/i18n/config";
import { createTranslator } from "@/lib/i18n/translate";
import { requireProductOwnerContext } from "@/features/showroom-shell/context";
import { moduleBase } from "@/lib/workspace/module-base";
import { ShowroomPageHero, MY_PRODUCTS_HERO_ART } from "@/features/showroom-shell/page-hero";
import { ProductForm } from "@/features/marketplace/seller/product-form";
import { PackageIcon } from "@/components/ui/icons";
import { videoEnabled } from "@/server/video/playback";
import { loadProductTypeSchemas } from "@/server/queries/marketplace-seller-catalog";

export const dynamic = "force-dynamic";

/**
 * `<module>/my-products/new` - the ONE product form (ADR-0042): the product is entered once here, the platform team approves it,
 * and it is then visible to B2B buyers. Listing it in the Marketplace is a later, separate step.
 */
export default async function ShowroomNewProductPage() {
  const { supabase, org } = await requireProductOwnerContext();
  const base = await moduleBase();
  // Creating needs catalog.write (or ownership); the database enforces it again.
  if (!org.capabilities.includes("catalog.write") && !org.capabilities.includes("org.manage")) notFound();
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const t = createTranslator(locale);
  const schemas = await loadProductTypeSchemas(supabase);
  return (
    <div className={`flex flex-col gap-md ${media.scope}`} data-testid="new-product">
      <ShowroomPageHero
        locale={locale}
        titleId="new-product-title"
        Icon={PackageIcon}
        art={MY_PRODUCTS_HERO_ART}
        title={t("showroomProducts.createTitle")}
        subtitle={t("showroomProducts.createHeroSubtitle")}
        back={
          <ButtonLink href={`${base}/my-products`} variant="outline" size="sm" className="w-fit">
            <span aria-hidden="true" className="rtl:rotate-180">←</span>
            {t("showroomProducts.backToList")}
          </ButtonLink>
        }
      />
      <ProductForm unified organizationId={org.organizationId} schemas={schemas} video={videoEnabled() ? { current: null, gallery: [] } : null} />
    </div>
  );
}
