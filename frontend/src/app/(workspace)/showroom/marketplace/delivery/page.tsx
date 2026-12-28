import { getMessages } from "@/lib/i18n/translate";
import { PageHeader } from "@/components/ui/workspace-layout";
import { ButtonLink } from "@/components/ui/controls";
import { ChevronLeftIcon, ChevronRightIcon, TruckIcon } from "@/components/ui/icons";
import { requireApprovedSeller } from "@/features/marketplace/seller/seller-gate";
import { DeliveryEditor } from "@/features/marketplace/seller/delivery-editor";
import type { DeliveryPlan } from "@/features/marketplace/seller/delivery-plan-model";
import { EMPTY_SETTINGS, type StoredRate, type StoredSettings } from "@/features/marketplace/seller/delivery-model";

export const dynamic = "force-dynamic";

/**
 * /showroom/marketplace/delivery - what this showroom charges to deliver to each place it covers (the places are
 * chosen on /showroom/marketplace/areas), and whether buyers may pick up from it. Buyers see these prices in their
 * Marketplace cart. Read and written through the seller RPCs (Migration 12) under the seller's own
 * session; while customers pay Aladdin the showroom chooses who delivers and prices zones instead (delivery-plan.tsx).
 * The database re-checks membership, catalogue authority and seller standing on every save.
 */
export default async function MarketplaceDeliveryPage() {
  const { supabase, org, locale } = await requireApprovedSeller();
  const t = getMessages(locale).marketplaceSeller;
  const [{ data }, { data: planData }] = await Promise.all([
    supabase.rpc("marketplace_seller_delivery_get", { p_organization_id: org.organizationId }),
    supabase.rpc("marketplace_seller_delivery_plan_get", { p_organization_id: org.organizationId }),
  ]);
  // No answer (a database without stage 2) means the switch cannot be on: today's page.
  const plan = (planData ?? undefined) as unknown as DeliveryPlan | undefined;
  const settings = (data ?? { rates: [], pickup_available: false }) as unknown as {
    rates?: StoredRate[];
    pickup_available?: boolean;
    settings?: StoredSettings;
    missing?: string[];
    free_shipping_product_count?: number;
  };
  return (
    <div className="flex flex-col gap-lg pb-16 tablet:pb-0">
      <PageHeader
        locale={locale}
        Icon={TruckIcon}
        title={t.delivery.title}
        subtitle={plan?.on ? undefined : t.delivery.subtitle}
        toolbar={
          <ButtonLink href="/showroom/marketplace/products" variant="outline">
            {locale === "ar" ? <ChevronRightIcon size={16} /> : <ChevronLeftIcon size={16} />}
            {t.delivery.back}
          </ButtonLink>
        }
      />
      <DeliveryEditor
        organizationId={org.organizationId}
        initialRates={settings.rates ?? []}
        initialPickup={Boolean(settings.pickup_available)}
        initialSettings={settings.settings ?? EMPTY_SETTINGS}
        initialMissing={settings.missing ?? []}
        freeShippingCount={Number(settings.free_shipping_product_count ?? 0)}
        plan={plan}
      />
    </div>
  );
}
