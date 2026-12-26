import { cookies } from "next/headers";
import { StatePanel } from "@/components/ui/primitives";
import { DeliveryNav } from "@/features/admin/marketplace/delivery-nav";
import { ShowroomDelivery } from "@/features/admin/marketplace/showroom-delivery";
import { waitingCount, type Showroom } from "@/features/admin/marketplace/showroom-delivery-model";
import { AdminHeader } from "@/features/admin/parts";
import { LOCALE_COOKIE, resolveLocale } from "@/lib/i18n/config";
import { createTranslator } from "@/lib/i18n/translate";
import { can } from "@/lib/permissions/admin";
import { getServerSupabase } from "@/lib/supabase/server";
import { requireAdminRoute } from "@/server/authorization/admin";

export const dynamic = "force-dynamic";

type Raw = { in_use: boolean; self_delivery: "none" | "approved" | "all"; showrooms: Showroom[] };

/** Showrooms that deliver themselves, against our prices. Deciding needs `marketplace_delivery.review`; the database checks it again. */
export default async function AdminShowroomDeliveryPage() {
  const access = await requireAdminRoute("/admin/marketplace/delivery/showrooms");
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const t = createTranslator(locale);
  const { data, error } = await (await getServerSupabase()).rpc("admin_marketplace_showroom_delivery");
  const raw = data as unknown as Raw | null;
  const canReview = can(access, "marketplace_delivery.review");
  return (
    <div className="flex flex-col gap-lg" data-testid="admin-showroom-delivery">
      <AdminHeader locale={locale} title={t("marketplaceDelivery.showrooms.title")} subtitle={t("marketplaceDelivery.showrooms.subtitle")} />
      <DeliveryNav current="showrooms" waiting={waitingCount(raw?.showrooms ?? [])} t={t} />
      {error || !raw ? (
        <StatePanel tone="danger" title={t(`marketplaceDelivery.errors.${error?.code === "42501" ? "forbidden" : "unavailable"}`)} />
      ) : (
        <>
          {raw.in_use ? null : <p className="rounded-md border bg-info/10 p-md text-body text-fg">{t("marketplaceDelivery.notice")}</p>}
          {raw.self_delivery === "none" ? <StatePanel tone="neutral" title={t("marketplaceDelivery.showrooms.closed")} /> : null}
          {canReview ? null : <StatePanel tone="neutral" title={t("marketplaceDelivery.showrooms.reviewOnly")} />}
          <ShowroomDelivery showrooms={raw.showrooms} canReview={canReview} />
        </>
      )}
    </div>
  );
}
