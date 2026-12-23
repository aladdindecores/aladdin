import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { LOCALE_COOKIE, resolveLocale } from "@/lib/i18n/config";
import { getPageContext } from "@/server/queries/page-context";
import { verificationHrefFor } from "@/lib/workspace/model";
import { requireShowroomContext } from "@/features/showroom-shell/context";
import { SHOWROOM_GROUPS, canNavigate } from "@/features/showroom-shell/navigation";
import { VerificationPage } from "@/features/business-verification/verification-page";

export const dynamic = "force-dynamic";

export default async function ShowroomVerificationPage() {
  // The database's verification notifications all link here: every other business type is passed on to its own page.
  // This page sits in the (verification) group so the Showroom suite's own guard cannot redirect them first.
  const other = await getPageContext();
  if (other && other.org.orgType !== "showroom_dealer") redirect(verificationHrefFor(other.org.orgType));
  const ctx = await requireShowroomContext();
  // The same capability gate the sidebar applies; the RPCs refuse anyone without org.manage regardless.
  const item = SHOWROOM_GROUPS.flatMap((g) => g.items).find((entry) => entry.id === "verification");
  if (!item || !canNavigate(item, ctx.org.capabilities)) notFound();
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return <VerificationPage supabase={ctx.supabase} org={ctx.org} locale={locale} />;
}
