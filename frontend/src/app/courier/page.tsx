import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SignOutButton } from "@/components/layout/account-menu";
import { AppShell } from "@/components/layout/app-shell";
import { Brand } from "@/components/layout/brand";
import { NotificationsMenu } from "@/components/layout/header-panels";
import { LanguageSwitch, ThemeSwitch } from "@/components/layout/switchers";
import { StatePanel } from "@/components/ui/primitives";
import { courierErrorCode, type CourierBoard } from "@/features/marketplace/courier/courier-model";
import { CourierTrips } from "@/features/marketplace/courier/courier-trips";
import { toNotificationViews } from "@/features/notifications/view-model";
import { LOCALE_COOKIE, directionFor, resolveLocale } from "@/lib/i18n/config";
import { I18nProvider } from "@/lib/i18n/provider";
import { createTranslator } from "@/lib/i18n/translate";
import { can, isCourierOnly } from "@/lib/permissions/admin";
import { getServerSupabase } from "@/lib/supabase/server";
import { resolveTheme, resolveThemePreference, THEME_COOKIE } from "@/lib/theme/config";
import { requireUser } from "@/server/auth/session";
import { moduleBase } from "@/lib/workspace/module-base";
import { loadAdminAccess } from "@/server/authorization/admin";
import { countUnread, listNotifications } from "@/server/queries/notifications";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Trips | Aladdin", robots: { index: false, follow: false } };

/**
 * The trips of the signed-in courier (ADR-0046, stage 4). Outside the Admin console on purpose: a courier sees nothing else there.
 * Not behind the payment switch: a trip that started is finished here even after the switch is turned off.
 */
export default async function CourierPage() {
  await requireUser("/courier");
  const access = await loadAdminAccess();
  if (!can(access, "marketplace_delivery.deliver")) redirect("/");
  const store = await cookies();
  const locale = resolveLocale(store.get(LOCALE_COOKIE)?.value);
  const t = createTranslator(locale);
  const supabase = await getServerSupabase();
  const [{ data, error }, rows, unread] = await Promise.all([supabase.rpc("marketplace_courier_board"), listNotifications(supabase, {}), countUnread(supabase, {})]);

  return (
    <I18nProvider locale={locale} dir={directionFor(locale)}>
      <AppShell
        header={
          <header className="sticky top-0 border-b bg-surface shadow-raised tablet:static tablet:mx-auto tablet:w-full tablet:max-w-xl tablet:rounded-lg tablet:border" style={{ zIndex: 200 }}>
            <div className="mx-auto flex w-full max-w-xl items-center justify-between gap-sm px-md py-sm">
              {isCourierOnly(access) ? <Brand name={t("common.appName")} size="sm" /> : <Link href="/admin" aria-label={t("admin.title")}><Brand name={t("common.appName")} size="sm" /></Link>}
              <div className="flex shrink-0 items-center gap-1">
                <NotificationsMenu items={toNotificationViews(rows, t, locale, await moduleBase())} unreadCount={unread} />
                <LanguageSwitch />
                <ThemeSwitch current={resolveTheme(resolveThemePreference(store.get(THEME_COOKIE)?.value))} compact />
                <SignOutButton />
              </div>
            </div>
          </header>
        }
      >
        <div className="mx-auto w-full max-w-xl">
          {error || !data ? <StatePanel tone="danger" title={t(`marketplaceCouriers.errors.${courierErrorCode(error ?? {})}`)} /> : <CourierTrips board={data as unknown as CourierBoard} />}
        </div>
      </AppShell>
    </I18nProvider>
  );
}
