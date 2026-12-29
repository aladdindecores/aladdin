import { cookies } from "next/headers";
import { StatePanel } from "@/components/ui/primitives";
import { CouriersBoard } from "@/features/admin/marketplace/couriers-board";
import type { CouriersBoardData } from "@/features/admin/marketplace/couriers-model";
import { AdminHeader } from "@/features/admin/parts";
import { courierErrorCode } from "@/features/marketplace/courier/courier-model";
import { resolveLocale, LOCALE_COOKIE } from "@/lib/i18n/config";
import { createTranslator } from "@/lib/i18n/translate";
import { can } from "@/lib/permissions/admin";
import { getServerSupabase } from "@/lib/supabase/server";
import { requireAdminRoute } from "@/server/authorization/admin";

export const dynamic = "force-dynamic";

/**
 * Couriers of orders paid to Aladdin (ADR-0046, stage 4): who takes which order, and the cash they still hold. Not behind the payment
 * switch: an order on its way is finished here even after the switch is turned off.
 */
export default async function MarketplaceCouriersPage() {
  const access = await requireAdminRoute("/admin/marketplace/couriers");
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const t = createTranslator(locale);
  const { data, error } = await (await getServerSupabase()).rpc("admin_marketplace_couriers");
  return (
    <div className="flex flex-col gap-lg">
      <AdminHeader locale={locale} title={t("marketplaceCouriers.title")} subtitle={t("marketplaceCouriers.subtitle")} />
      {error || !data ? (
        <StatePanel tone="danger" title={t(`marketplaceCouriers.errors.${courierErrorCode(error ?? {})}`)} />
      ) : (
        <CouriersBoard data={data as unknown as CouriersBoardData} canInvite={can(access, "admin_staff.manage")} />
      )}
    </div>
  );
}
