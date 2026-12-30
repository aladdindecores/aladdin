import { cookies } from "next/headers";
import { StatePanel } from "@/components/ui/primitives";
import { AccountsReview } from "@/features/admin/marketplace/accounts-review";
import { AdminHeader } from "@/features/admin/parts";
import { ACCOUNT_PAGE_SIZE, accountErrorCode, isAccountTab, type AccountList, type AccountTab } from "@/features/marketplace/accounts/account-model";
import { resolveLocale, LOCALE_COOKIE } from "@/lib/i18n/config";
import { createTranslator } from "@/lib/i18n/translate";
import { getServerSupabase } from "@/lib/supabase/server";
import { requireAdminRoute } from "@/server/authorization/admin";
import { marketplacePrivateImageUrls } from "@/server/media/marketplace-public-images";

export const dynamic = "force-dynamic";

/**
 * The accounts of showrooms (ADR-0046, stage 5), for `marketplace_payouts.manage`; the database decides again on every read and
 * payment. Not behind the payment switch: money of finished orders is settled even after the switch is turned off.
 */
export default async function MarketplaceAccountsPage({ searchParams }: { searchParams: Promise<{ tab?: string; page?: string }> }) {
  await requireAdminRoute("/admin/marketplace/accounts");
  const sp = await searchParams;
  const page = Math.max(1, Math.trunc(Number(sp.page)) || 1);
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const t = createTranslator(locale);
  const supabase = await getServerSupabase();
  const read = (p_tab: AccountTab) => supabase.rpc("admin_marketplace_accounts", { p_tab, p_limit: ACCOUNT_PAGE_SIZE, p_offset: (page - 1) * ACCOUNT_PAGE_SIZE });

  let tab: AccountTab = isAccountTab(sp.tab) ? sp.tab : "pay";
  let { data, error } = await read(tab);
  // a notification about a receipt opens the page without a tab
  if (!sp.tab && (data as unknown as AccountList | null)?.counts.receipts) {
    tab = "owed";
    ({ data, error } = await read(tab));
  }

  const header = <AdminHeader locale={locale} title={t("marketplaceAccounts.admin.title")} subtitle={t("marketplaceAccounts.admin.subtitle")} />;
  if (error || !data) {
    return (
      <div className="flex flex-col gap-lg">
        {header}
        <StatePanel tone="danger" title={t(`marketplaceAccounts.errors.${accountErrorCode(error ?? {})}`)} />
      </div>
    );
  }
  const list = data as unknown as AccountList;
  const images = await marketplacePrivateImageUrls(supabase, list.accounts.flatMap((a) => (a.pending?.receipt_key ? [a.pending.receipt_key] : [])), "card");
  return (
    <div className="flex flex-col gap-lg">
      {header}
      <AccountsReview list={list} tab={tab} images={Object.fromEntries(images)} page={page} />
    </div>
  );
}
