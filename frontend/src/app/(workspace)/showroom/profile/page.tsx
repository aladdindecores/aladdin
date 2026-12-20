import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireShowroomContext } from "@/features/showroom-shell/context";
import { ShowroomSettings } from "@/features/showroom-shell/settings/settings";
import { BusinessProfile } from "@/features/profile/business-profile";
import { loadBusinessAccount } from "@/server/queries/business-account";
import { LOCALE_COOKIE, resolveLocale } from "@/lib/i18n/config";
import { moduleBase } from "@/lib/workspace/module-base";

export const dynamic = "force-dynamic";

/** The owner gets the business profile; anyone else the business section of the settings. `/showroom/*` also serves other types. */
export default async function ShowroomProfilePage() {
  const base = await moduleBase();
  if (base !== "/showroom") redirect(`${base}/profile`);
  const ctx = await requireShowroomContext();
  const account = await loadBusinessAccount();
  if (account) return <BusinessProfile account={account} settingsHref={`${base}/settings`} />;
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return <ShowroomSettings ctx={ctx} locale={locale} section="business" />;
}
