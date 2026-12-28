import { cookies } from "next/headers";
import { StatePanel } from "@/components/ui/primitives";
import { DeliveryNav } from "@/features/admin/marketplace/delivery-nav";
import { DeliveryPricesForm } from "@/features/admin/marketplace/delivery-prices";
import { changeText, type DeliveryChange } from "@/features/admin/marketplace/delivery-text";
import { SettingsHistory } from "@/features/admin/marketplace/settings-parts";
import { waitingCount, type Showroom } from "@/features/admin/marketplace/showroom-delivery-model";
import { AdminHeader } from "@/features/admin/parts";
import { LOCALE_COOKIE, resolveLocale } from "@/lib/i18n/config";
import { createTranslator } from "@/lib/i18n/translate";
import { deliveryPricesSchema } from "@/lib/marketplace/delivery-prices";
import { can } from "@/lib/permissions/admin";
import { getServerSupabase } from "@/lib/supabase/server";
import { displayDayKey } from "@/lib/ui/format";
import { requireAdminRoute } from "@/server/authorization/admin";

export const dynamic = "force-dynamic";

type Raw = {
  version: number;
  settings: unknown;
  in_use: boolean;
  history: { version: number; at: string; actor_name: string | null; reason: string; changes: DeliveryChange[] }[];
};

/** Marketplace delivery prices (ADR-0046). `marketplace_delivery.view` opens it; the database decides again on every call. */
export default async function AdminMarketplaceDeliveryPage() {
  const access = await requireAdminRoute("/admin/marketplace/delivery");
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const t = createTranslator(locale);
  const supabase = await getServerSupabase();
  const [{ data, error }, { data: list }, { data: types }] = await Promise.all([
    supabase.rpc("admin_marketplace_delivery_prices"),
    supabase.rpc("admin_marketplace_showroom_delivery"),
    supabase.from("marketplace_product_types").select("key, name_ar, name_en").order("sort_order"),
  ]);
  const raw = data as unknown as Raw | null;
  const prices = deliveryPricesSchema.safeParse(raw?.settings);
  const showrooms = (list as unknown as { showrooms: Showroom[] } | null)?.showrooms ?? [];
  const header = (
    <>
      <AdminHeader locale={locale} title={t("marketplaceDelivery.title")} subtitle={t("marketplaceDelivery.subtitle")} />
      <DeliveryNav current="prices" waiting={waitingCount(showrooms)} t={t} />
    </>
  );
  if (error || !raw || !prices.success || !types) {
    return (
      <div className="flex flex-col gap-lg">
        {header}
        <StatePanel tone="danger" title={t(`marketplaceDelivery.errors.${error?.code === "42501" ? "forbidden" : "unavailable"}`)} />
      </div>
    );
  }
  const canManage = can(access, "marketplace_delivery.manage");
  const names = types.map((type) => ({ key: type.key, name: locale === "ar" ? type.name_ar : type.name_en }));
  return (
    <div className="flex flex-col gap-lg" data-testid="admin-marketplace-delivery">
      {header}
      {raw.in_use ? null : <p className="rounded-md border bg-info/10 p-md text-body text-fg">{t("marketplaceDelivery.notice")}</p>}
      {canManage ? null : <StatePanel tone="neutral" title={t("marketplaceDelivery.viewOnly")} />}
      <DeliveryPricesForm key={raw.version} prices={prices.data} version={raw.version} types={names} canManage={canManage} today={displayDayKey(new Date())} />
      <SettingsHistory
        testId="delivery-prices-history"
        items={raw.history.map((h) => ({ version: h.version, at: h.at, actorName: h.actor_name, reason: h.reason, lines: h.changes.map((change) => changeText(change, names, t, locale)) }))}
      />
    </div>
  );
}
