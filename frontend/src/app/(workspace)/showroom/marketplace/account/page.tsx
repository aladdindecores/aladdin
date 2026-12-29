import { notFound } from "next/navigation";
import { MoneyIcon } from "@/components/ui/icons";
import { StatePanel } from "@/components/ui/primitives";
import { PageHeader } from "@/components/ui/workspace-layout";
import { ACCOUNT_PAGE_SIZE, accountErrorCode, type SellerAccount } from "@/features/marketplace/accounts/account-model";
import { ShowroomAccountView } from "@/features/marketplace/accounts/showroom-account";
import { createTranslator } from "@/lib/i18n/translate";
import { getPageContext } from "@/server/queries/page-context";

export const dynamic = "force-dynamic";

/**
 * /showroom/marketplace/account - the showroom's account with Aladdin (ADR-0046, stage 5). Unlike the other Marketplace pages it
 * stays open for a suspended showroom, which still receives its money and pays what it owes. The database checks the reader.
 */
export default async function MarketplaceAccountPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const ctx = await getPageContext();
  if (!ctx) notFound();
  const { supabase, org, locale } = ctx;
  const page = Math.max(1, Math.trunc(Number((await searchParams).page)) || 1);
  const t = createTranslator(locale);
  const { data, error } = await supabase.rpc("marketplace_seller_account", {
    p_organization_id: org.organizationId,
    p_limit: ACCOUNT_PAGE_SIZE,
    p_offset: (page - 1) * ACCOUNT_PAGE_SIZE,
  });
  return (
    <div className="flex flex-col gap-lg pb-16 tablet:pb-0">
      <PageHeader locale={locale} Icon={MoneyIcon} title={t("marketplaceAccounts.seller.title")} subtitle={t("marketplaceAccounts.seller.subtitle")} />
      {error || !data ? (
        <StatePanel tone="danger" title={t(`marketplaceAccounts.errors.${accountErrorCode(error ?? {})}`)} />
      ) : (
        <ShowroomAccountView account={data as unknown as SellerAccount} page={page} />
      )}
    </div>
  );
}
