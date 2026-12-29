import { redirect } from "next/navigation";
import { getServerSupabase } from "@/lib/supabase/server";
import { getBusinessEmailAdminClient } from "@/lib/supabase/admin-server";
import { MailIcon } from "@/components/ui/icons";
import { PageHeader } from "@/components/ui/workspace-layout";
import { createTranslator } from "@/lib/i18n/translate";
import { moduleBase } from "@/lib/workspace/module-base";
import { sha256Bytes } from "@/server/identity/contact-email";
import { peekBusinessEmailLink } from "@/server/identity/business-email";
import { getPageContext } from "@/server/queries/page-context";
import { BusinessEmailConfirm } from "@/features/settings/business-email-confirm";

export const dynamic = "force-dynamic";

/**
 * `/<module>/settings/business-email?token=...`: where the link in the business e-mail message ends, inside the business's own
 * pages. Opening it confirms nothing (mail scanners open links): it shows the address and a Confirm button. Anyone who does not
 * manage that business sees an invalid link. Serves every module, the Showroom included.
 */
export default async function BusinessEmailPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const raw = (await searchParams).token;
  const token = typeof raw === "string" ? raw : "";
  const base = await moduleBase();
  if (!token) redirect(`${base}/settings`);
  const [ctx, { data }] = await Promise.all([getPageContext(), (await getServerSupabase()).auth.getUser()]);
  if (!ctx || !data.user) return null;
  const link = await peekBusinessEmailLink({ service: getBusinessEmailAdminClient(), sha256: sha256Bytes }, data.user.id, token);
  return (
    <div className="flex flex-col gap-lg pb-16 tablet:pb-0" data-testid="business-email-confirm">
      <PageHeader locale={ctx.locale} Icon={MailIcon} title={createTranslator(ctx.locale)("businessEmail.title")} />
      <BusinessEmailConfirm token={token} state={link.state} email={link.email} settingsHref={`${base}/settings`} />
    </div>
  );
}
