import type { Locale } from "@/lib/i18n/locales";
import { loadOrganizationApplications } from "@/server/queries/organization-applications";
import { loadCoOwnerState } from "@/server/queries/organization-governance";
import type { PageContext } from "@/server/queries/page-context";
import { ApplicationStatusSection } from "@/features/organization/application-center";
import { BusinessBadge } from "./business-badge";

/** `/<type>/verification`: the Admin's approval of the business account first, its Verified badge below. */
export async function VerificationPage({ supabase, org, locale }: { supabase: PageContext["supabase"]; org: PageContext["org"]; locale: Locale }) {
  const [{ rows }, coOwners] = await Promise.all([loadOrganizationApplications(), loadCoOwnerState()]);
  return (
    <div className="flex flex-col gap-lg">
      <ApplicationStatusSection row={rows.find((r) => r.organizationId === org.organizationId) ?? null} coOwners={coOwners.filter((c) => c.organizationId === org.organizationId)} />
      <BusinessBadge supabase={supabase} organizationId={org.organizationId} locale={locale} />
    </div>
  );
}
