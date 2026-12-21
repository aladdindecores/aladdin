import type { SupabaseClient } from "@supabase/supabase-js";
import { BusinessAddresses, type BranchCardRow, type BranchSuggestion } from "@/features/marketplace/addresses/business-addresses";
import { Card, SectionTitle } from "@/components/ui/primitives";
import { MapPinIcon } from "@/components/ui/icons";
import { readMapsConfig } from "@/lib/env/maps";
import type { Locale } from "@/lib/i18n/locales";
import { getMessages } from "@/lib/i18n/translate";
import { CITIES_BY_GOVERNORATE, GOVERNORATE_OPTIONS } from "@/lib/installer/location-data";
import type { BranchLocationValue } from "@/lib/location/describe-location";
import { formatCount } from "@/lib/ui/format";
import { loadBusinessAccount } from "@/server/queries/business-account";
import { loadBusinessAddresses } from "@/server/queries/business-addresses";
import { loadManagedBranches } from "@/server/queries/organization-governance";
import type { Database } from "@/types/database.types";

/**
 * The Branches card of Settings, shared by the Showroom's settings page and the other accounts' one: every branch as a card with
 * its one address, the edit pencil, verification and deactivate, and "Add branch" (the branch and its address are created together).
 */
export async function BranchesCard({ supabase, org, locale, canManageBranches, defaultRecipientPhone }: {
  supabase: SupabaseClient<Database>;
  org: { organizationId: string; branches: { id: string; name: string }[] };
  locale: Locale;
  canManageBranches: boolean;
  /** Where a new recipient number starts (the account's own number). Left out: the business account's own number is read here. */
  defaultRecipientPhone?: string | null;
}) {
  const m = getMessages(locale);
  const recipientStart = defaultRecipientPhone !== undefined ? defaultRecipientPhone : ((await loadBusinessAccount())?.contactPhone ?? null);
  const [{ data: record }, { data: branchRows }, managed, addresses] = await Promise.all([
    supabase.from("organizations").select("status, timezone").eq("id", org.organizationId).maybeSingle(),
    org.branches.length > 0
      ? supabase.from("branches").select("id, name, name_ar, name_en, address_ar, address_en, timezone, governorate_key, city_key, city_custom_name").in("id", org.branches.map((b) => b.id))
      : Promise.resolve({ data: [] as never[] }),
    canManageBranches ? loadManagedBranches(org.organizationId) : Promise.resolve([]),
    loadBusinessAddresses(org.organizationId),
  ]);
  const details = new Map((branchRows ?? []).map((b) => [b.id, b]));
  // The governorate / city given at registration, per branch (read under the caller's own RLS).
  const locations: Record<string, BranchLocationValue> = Object.fromEntries(
    (branchRows ?? []).map((b) => [b.id, { governorate: b.governorate_key, city: b.city_key, cityCustomName: b.city_custom_name }]),
  );
  // The governorate and city given at registration, offered as the start of the address of a branch that has none yet.
  const suggestions: Record<string, BranchSuggestion> = {};
  const ar = locale === "ar";
  for (const b of canManageBranches ? org.branches : []) {
    if (addresses.some((a) => a.branchId === b.id)) continue;
    const loc = locations[b.id];
    const gov = GOVERNORATE_OPTIONS.find((g) => g.value === (loc?.governorate ?? "").replace(/_/g, "-"));
    if (!gov) continue;
    const city = CITIES_BY_GOVERNORATE[gov.value]?.find((c) => c.value === (loc?.city ?? "").replace(/_/g, "-"));
    suggestions[b.id] = { governorate_key: gov.value, area_key: city?.value ?? "", label: [city, gov].filter(Boolean).map((x) => (ar ? x!.ar : x!.en)).join(ar ? "، " : ", ") };
  }
  // Managers see every branch with its governance state; everyone else sees the branches they can reach, read-only.
  const rows: BranchCardRow[] = canManageBranches
    ? managed.map((r) => ({ ...r, canManage: true }))
    : org.branches.map((b) => ({
        id: b.id,
        name: b.name,
        nameAr: details.get(b.id)?.name_ar ?? null,
        nameEn: details.get(b.id)?.name_en ?? null,
        isActive: true,
        locationVerified: false,
        reviewStatus: null,
        reviewReason: null,
        hasUnreviewedChanges: false,
        canManage: false,
      }));
  return (
    <Card>
      <SectionTitle icon={<MapPinIcon size={18} />}>
        {m.settings.branches}
        <span className="ms-2 text-label font-normal text-fg-muted">
          {org.branches.length === 1 ? m.settings.branchCountOne : m.settings.branchCount.replace("{count}", formatCount(org.branches.length, locale))}
        </span>
      </SectionTitle>
      <div className="mt-md">
        {rows.length === 0 && !canManageBranches ? (
          <p className="text-body text-fg-muted">{m.settings.noBranches}</p>
        ) : (
          <BusinessAddresses
            orgId={org.organizationId}
            rows={rows}
            addresses={addresses}
            defaultRecipientPhone={recipientStart}
            mapsConfig={readMapsConfig()}
            orgIsApproved={record?.status === "active"}
            canAddBranch={canManageBranches && record?.status === "active"}
            suggestions={suggestions}
          />
        )}
      </div>
    </Card>
  );
}
