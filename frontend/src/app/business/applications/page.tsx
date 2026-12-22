import { redirect } from "next/navigation";
import { getRegistrationState, hasAppAccess } from "@/server/queries/registration";
import { getWorkspaces } from "@/server/queries/workspace";
import { businessEntries, verificationHrefFor } from "@/lib/workspace/model";

export const dynamic = "force-dynamic";

/**
 * Retired: one login, one business, so there is no list of applications. The business's approval status lives on its own
 * verification page; kept as a redirect for old notifications and bookmarks.
 */
export default async function OrganizationApplicationsPage() {
  const state = await getRegistrationState();
  if (state === "unverified") redirect("/auth/sign-in");
  if (!hasAppAccess(state)) redirect("/onboarding");
  const business = businessEntries((await getWorkspaces()).entries)[0];
  redirect(business ? verificationHrefFor(business.orgType) : "/business/new");
}
