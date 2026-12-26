import { cookies } from "next/headers";
import { StatePanel } from "@/components/ui/primitives";
import { PaymentSettingsForm } from "@/features/admin/marketplace/payment-settings";
import { PaymentSettingsHistory, type PaymentSettingsChange } from "@/features/admin/marketplace/payment-settings-history";
import { AdminHeader } from "@/features/admin/parts";
import { LOCALE_COOKIE, resolveLocale } from "@/lib/i18n/config";
import { createTranslator } from "@/lib/i18n/translate";
import { paymentSettingsSchema } from "@/lib/marketplace/payment-settings";
import { can } from "@/lib/permissions/admin";
import { getServerSupabase } from "@/lib/supabase/server";
import { displayDayKey } from "@/lib/ui/format";
import { requireAdminRoute } from "@/server/authorization/admin";

export const dynamic = "force-dynamic";

type Raw = {
  version: number;
  settings: unknown;
  history: { version: number; at: string; actor_name: string | null; reason: string; changes: PaymentSettingsChange[] }[];
};

/** Marketplace payment settings (ADR-0046). `marketplace_payments.view` opens it; the database decides again on every call. */
export default async function AdminMarketplacePaymentsPage() {
  const access = await requireAdminRoute("/admin/marketplace/payments");
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const t = createTranslator(locale);
  const { data, error } = await (await getServerSupabase()).rpc("admin_marketplace_payment_settings");
  const raw = data as unknown as Raw | null;
  const settings = paymentSettingsSchema.safeParse(raw?.settings);
  const header = <AdminHeader locale={locale} title={t("marketplacePayments.title")} subtitle={t("marketplacePayments.subtitle")} />;
  if (error || !raw || !settings.success) {
    return (
      <div className="flex flex-col gap-lg">
        {header}
        <StatePanel tone="danger" title={t(`marketplacePayments.errors.${error?.code === "42501" ? "forbidden" : "unavailable"}`)} />
      </div>
    );
  }
  const canManage = can(access, "marketplace_payments.manage");
  return (
    <div className="flex flex-col gap-lg" data-testid="admin-marketplace-payments">
      {header}
      <p className="rounded-md border bg-info/10 p-md text-body text-fg">{t("marketplacePayments.notice")}</p>
      {canManage ? null : <StatePanel tone="neutral" title={t("marketplacePayments.viewOnly")} />}
      <PaymentSettingsForm key={raw.version} settings={settings.data} version={raw.version} canManage={canManage} today={displayDayKey(new Date())} />
      <PaymentSettingsHistory
        locale={locale}
        items={raw.history.map((h) => ({ version: h.version, at: h.at, actorName: h.actor_name, reason: h.reason, changes: h.changes }))}
      />
    </div>
  );
}
