import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getServerSupabase } from "@/lib/supabase/server";
import { getBusinessEmailAdminClient } from "@/lib/supabase/admin-server";
import { createTranslator } from "@/lib/i18n/translate";
import { resolveLocale, LOCALE_COOKIE } from "@/lib/i18n/config";
import { moduleBase } from "@/lib/workspace/module-base";
import { sha256Bytes } from "@/server/identity/contact-email";
import { peekBusinessEmailLink } from "@/server/identity/business-email";
import { BusinessEmailConfirm } from "@/features/settings/business-email-confirm";

export const dynamic = "force-dynamic";

/**
 * `/settings/business-email/confirm?token=...` - the link in the business e-mail message. Opening it confirms nothing (mail
 * scanners open links): it shows the address and a Confirm button. Anyone who does not manage that business sees an invalid link.
 */
export default async function BusinessEmailConfirmPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const raw = (await searchParams).token;
  const token = typeof raw === "string" ? raw : "";
  const { data } = await (await getServerSupabase()).auth.getUser();
  if (!data.user) redirect(`/auth/sign-in?next=${encodeURIComponent(`/settings/business-email/confirm?token=${encodeURIComponent(token)}`)}`);

  const [link, base, store] = await Promise.all([
    peekBusinessEmailLink({ service: getBusinessEmailAdminClient(), sha256: sha256Bytes }, data.user.id, token),
    moduleBase(),
    cookies(),
  ]);
  const t = createTranslator(resolveLocale(store.get(LOCALE_COOKIE)?.value));
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-md" data-testid="business-email-confirm">
      <h1 className="text-headline text-fg">{t("businessEmail.title")}</h1>
      <BusinessEmailConfirm token={token} state={link.state} email={link.email} settingsHref={`${base}/settings`} />
    </div>
  );
}
