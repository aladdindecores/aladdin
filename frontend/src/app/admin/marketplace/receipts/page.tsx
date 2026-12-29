import { cookies } from "next/headers";
import { StatePanel } from "@/components/ui/primitives";
import { receiptErrorCode, isReceiptTab, type ReceiptList, type ReceiptTab } from "@/features/admin/marketplace/receipts-model";
import { ReceiptsReview } from "@/features/admin/marketplace/receipts-review";
import { AdminHeader } from "@/features/admin/parts";
import { resolveLocale, LOCALE_COOKIE } from "@/lib/i18n/config";
import { createTranslator } from "@/lib/i18n/translate";
import { can } from "@/lib/permissions/admin";
import { getServerSupabase } from "@/lib/supabase/server";
import { requireAdminRoute } from "@/server/authorization/admin";
import { marketplacePrivateImageUrls } from "@/server/media/marketplace-public-images";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;

/**
 * Money buyers sent to Aladdin (ADR-0046, stage 3). `marketplace_receipts.review` opens the receipts, `marketplace_payouts.manage`
 * the money to send back; the database decides again on every read and decision. Not behind the payment switch: an order paid to
 * Aladdin is finished here even after the switch is turned off. Receipt images are read under the admin's own session.
 */
export default async function MarketplaceReceiptsPage({ searchParams }: { searchParams: Promise<{ tab?: string; page?: string }> }) {
  const access = await requireAdminRoute("/admin/marketplace/receipts");
  const sp = await searchParams;
  const review = can(access, "marketplace_receipts.review");
  const payouts = can(access, "marketplace_payouts.manage");
  const page = Math.max(1, Math.trunc(Number(sp.page)) || 1);
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const t = createTranslator(locale);
  const supabase = await getServerSupabase();
  const read = (p_tab: ReceiptTab) => supabase.rpc("admin_marketplace_receipts", { p_tab, p_limit: PAGE_SIZE, p_offset: (page - 1) * PAGE_SIZE });

  const asked = isReceiptTab(sp.tab) && (sp.tab === "refunds" ? payouts : review) ? sp.tab : null;
  let tab: ReceiptTab = asked ?? (review ? "review" : "refunds");
  let { data, error } = await read(tab);
  // notifications open the page without a tab: show the money to send back when no receipt is waiting
  const counts = (data as unknown as ReceiptList | null)?.counts;
  if (!asked && tab === "review" && counts && !counts.review && counts.refunds) {
    tab = "refunds";
    ({ data, error } = await read(tab));
  }

  const header = <AdminHeader locale={locale} title={t("marketplaceReceipts.title")} subtitle={t("marketplaceReceipts.subtitle")} />;
  if (error || !data) {
    return (
      <div className="flex flex-col gap-lg">
        {header}
        <StatePanel tone="danger" title={t(`marketplaceReceipts.errors.${receiptErrorCode(error ?? {})}`)} />
      </div>
    );
  }
  const list = data as unknown as ReceiptList;
  const images = await marketplacePrivateImageUrls(supabase, list.items.flatMap((item) => (item.receipt ? [item.receipt.object_key] : [])), "card");
  return (
    <div className="flex flex-col gap-lg">
      {header}
      <ReceiptsReview list={list} tab={tab} images={Object.fromEntries(images)} page={page} pageSize={PAGE_SIZE} />
    </div>
  );
}
