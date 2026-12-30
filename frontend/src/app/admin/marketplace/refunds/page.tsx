import { cookies } from "next/headers";
import { StatePanel } from "@/components/ui/primitives";
import { isRefundTab, refundErrorCode, type RefundList } from "@/features/admin/marketplace/refunds-model";
import { RefundsReview } from "@/features/admin/marketplace/refunds-review";
import { AdminHeader } from "@/features/admin/parts";
import { resolveLocale, LOCALE_COOKIE } from "@/lib/i18n/config";
import { createTranslator } from "@/lib/i18n/translate";
import { getServerSupabase } from "@/lib/supabase/server";
import { requireAdminRoute } from "@/server/authorization/admin";
import { marketplacePrivateImageUrls } from "@/server/media/marketplace-public-images";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;

/**
 * Money that goes back to buyers (ADR-0046, stage 6): cancelled, refused and returned orders in one list, the most urgent first.
 * The database checks `marketplace_payouts.manage` again on every read and decision. Not behind the payment switch: an order paid
 * to Aladdin is finished here even after the switch is turned off.
 */
export default async function MarketplaceRefundsPage({ searchParams }: { searchParams: Promise<{ tab?: string; page?: string }> }) {
  await requireAdminRoute("/admin/marketplace/refunds");
  const sp = await searchParams;
  const tab = isRefundTab(sp.tab) ? sp.tab : "due";
  const page = Math.max(1, Math.trunc(Number(sp.page)) || 1);
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const t = createTranslator(locale);
  const supabase = await getServerSupabase();
  const { data, error } = await supabase.rpc("admin_marketplace_refunds", { p_tab: tab, p_limit: PAGE_SIZE, p_offset: (page - 1) * PAGE_SIZE });
  const header = <AdminHeader locale={locale} title={t("marketplaceRefunds.title")} subtitle={t("marketplaceRefunds.subtitle")} />;
  if (error || !data) {
    return (
      <div className="flex flex-col gap-lg">
        {header}
        <StatePanel tone="danger" title={t(`marketplaceRefunds.errors.${refundErrorCode(error ?? {})}`)} />
      </div>
    );
  }
  const list = data as unknown as RefundList;
  const images = await marketplacePrivateImageUrls(supabase, list.items.flatMap((item) => (item.receipt_key ? [item.receipt_key] : [])), "card");
  return (
    <div className="flex flex-col gap-lg">
      {header}
      <RefundsReview list={list} tab={tab} images={Object.fromEntries(images)} page={page} pageSize={PAGE_SIZE} />
    </div>
  );
}
