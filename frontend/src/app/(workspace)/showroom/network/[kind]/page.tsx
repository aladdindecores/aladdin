import { notFound } from "next/navigation";
import { getPageContext } from "@/server/queries/page-context";
import { getMessages } from "@/lib/i18n/translate";
import { isNetworkKind, listOrganizations, NETWORK_KINDS, organizationRegions } from "@/server/queries/directory";
import { PageHeader } from "@/components/ui/workspace-layout";
import { BuildingIcon } from "@/components/ui/icons";
import { OrganizationDirectoryTable } from "@/features/directory/directory-tables";
import { NetworkFilters } from "@/features/directory/network-filters";
import { NETWORK_TITLES } from "@/features/directory/network-titles";
import { SHOWROOM_ROOT } from "@/features/showroom-shell/navigation";

export const dynamic = "force-dynamic";

/**
 * Network > Showrooms | Manufacturers | Importers | Suppliers | Contractors | Engineers.
 *
 * One page per kind of BUSINESS (`organizations.org_type`): the kind is a route segment checked against an allow-list,
 * never a free filter. Only organizations an Admin approved are listed (the public directory view enforces it) and the
 * verified badge is a separate mark on the row: approval decides who appears, verification only decorates. A business is
 * never its own counterparty, so the caller's own organization is left out.
 */
export default async function NetworkPage({
  params,
  searchParams,
}: {
  params: Promise<{ kind: string }>;
  searchParams: Promise<{ q?: string; verified?: string; region?: string }>;
}) {
  const { kind } = await params;
  if (!isNetworkKind(kind)) notFound();
  const ctx = await getPageContext();
  if (!ctx) return null;
  const { supabase, org, locale } = ctx;
  const m = getMessages(locale);
  const sp = await searchParams;
  const verifiedOnly = sp.verified === "1";

  const all = await listOrganizations(supabase, { types: [NETWORK_KINDS[kind]], search: sp.q, excludeOrgId: org.organizationId });
  // The governorate of each organization's main branch. A failed read only drops the region filter; it never hides the list.
  const regionOf = await organizationRegions(supabase, all.map((r) => r.id).filter((id): id is string => !!id));
  const governorates = m.onboarding.consumer.governorates as Record<string, string>;
  const regions = Array.from(new Set(regionOf.values()))
    .map((key): readonly [string, string] => [key, governorates[key] ?? key])
    .sort((a, b) => a[1].localeCompare(b[1], locale));
  const region = regions.some(([key]) => key === sp.region) ? (sp.region ?? "") : "";
  const rows = all.filter((r) => (!verifiedOnly || r.is_verified) && (!region || (r.id !== null && regionOf.get(r.id) === region)));
  const title = NETWORK_TITLES[kind][locale === "ar" ? "ar" : "en"];
  const ar = locale === "ar";

  return (
    <div className="flex flex-col gap-lg pb-16 tablet:pb-0">
      <PageHeader locale={locale} Icon={BuildingIcon} title={title} count={rows.length} />
      <NetworkFilters ar={ar} defaults={{ q: sp.q ?? "", verified: verifiedOnly, region }} regions={regions} />
      <OrganizationDirectoryTable
        base={SHOWROOM_ROOT}
        rows={rows}
        m={m}
        locale={locale}
        emptyTitle={ar ? "لا توجد نتائج" : "Nothing here yet"}
        emptyBody={ar ? "لا توجد جهات معتمدة من هذا النوع تطابق بحثك حاليًا." : "No approved businesses of this kind match your search right now."}
      />
    </div>
  );
}
