import { PageHeader } from "@/components/ui/workspace-layout";
import { MapPinIcon } from "@/components/ui/icons";
import { BranchesCard } from "@/features/organization/branches-card";
import { getPageContext } from "@/server/queries/page-context";

/**
 * A business account's addresses: one per branch (`business_addresses`), edited with the same card as Settings.
 * Each module serves it under its own URL; a member without branch rights reads it only (the database enforces the same).
 */
export default async function BusinessAddressesPage() {
  const ctx = await getPageContext();
  if (!ctx) return null;
  const { supabase, org, locale } = ctx;
  const canManageBranches = org.capabilities.includes("org.manage") || org.capabilities.includes("branch.manage");
  return (
    <div className="flex flex-col gap-lg pb-16 tablet:pb-0">
      <PageHeader locale={locale} Icon={MapPinIcon} title={locale === "ar" ? "العناوين" : "Addresses"} />
      <BranchesCard supabase={supabase} org={org} locale={locale} canManageBranches={canManageBranches} />
    </div>
  );
}
