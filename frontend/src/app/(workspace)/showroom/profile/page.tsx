import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireShowroomContext } from "@/features/showroom-shell/context";
import { ShowroomSettings } from "@/features/showroom-shell/settings/settings";
import { LOCALE_COOKIE, resolveLocale } from "@/lib/i18n/config";
import { moduleBase } from "@/lib/workspace/module-base";

export const dynamic = "force-dynamic";

/** The showroom's profile is the business section of its settings. `/showroom/*` also serves other business types. */
export default async function ShowroomProfilePage() {
  const base = await moduleBase();
  if (base !== "/showroom") redirect(`${base}/profile`);
  const ctx = await requireShowroomContext();
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return <ShowroomSettings ctx={ctx} locale={locale} section="business" />;
}
