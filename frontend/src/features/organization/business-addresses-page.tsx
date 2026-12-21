import Link from "next/link";
import { PageHeader } from "@/components/ui/workspace-layout";
import { MapPinIcon } from "@/components/ui/icons";
import { BranchesCard } from "@/features/organization/branches-card";
import { isMarketplaceOrderingEnabled } from "@/lib/env";
import { createTranslator } from "@/lib/i18n/translate";
import { loadBusinessAccount } from "@/server/queries/business-account";
import { getPageContext } from "@/server/queries/page-context";

/**
 * A business account's addresses: one per branch (`business_addresses`), each with who receives orders there, edited with the same
 * card as Settings. Each module serves it under its own URL; a member without branch rights reads it only (the database enforces
 * the same). A buyer who came from checkout (`?from=checkout`, the only value honoured: the target is fixed, never read from the
 * URL) also gets a way back to it.
 */
export default async function BusinessAddressesPage({ searchParams }: { searchParams?: Promise<{ from?: string | string[] }> } = {}) {
  const ctx = await getPageContext();
  if (!ctx) return null;
  const { supabase, org, locale } = ctx;
  const canManageBranches = org.capabilities.includes("org.manage") || org.capabilities.includes("branch.manage");
  const account = await loadBusinessAccount();
  const from = (await searchParams)?.from;
  const fromCheckout = from === "checkout" && isMarketplaceOrderingEnabled();
  return (
    <div className="flex flex-col gap-lg pb-16 tablet:pb-0">
      {fromCheckout ? (
        <Link href="/market/checkout" className="text-label font-medium text-accent hover:underline">
          {createTranslator(locale)("buyerAddresses.page.backToCheckout")}
        </Link>
      ) : null}
      <PageHeader locale={locale} Icon={MapPinIcon} title={locale === "ar" ? "العناوين" : "Addresses"} />
      <BranchesCard supabase={supabase} org={org} locale={locale} canManageBranches={canManageBranches} defaultRecipientPhone={account?.contactPhone ?? null} />
    </div>
  );
}
