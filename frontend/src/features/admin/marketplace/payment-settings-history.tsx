import { Card, SectionTitle } from "@/components/ui/primitives";
import type { Locale } from "@/lib/i18n/locales";
import { createTranslator, type TranslateFn } from "@/lib/i18n/translate";
import { PAYMENT_SETTINGS_START } from "@/lib/marketplace/payment-settings";
import { formatAdminDateTime, formatMoney, formatNumber } from "@/lib/ui/format";

export type PaymentSettingsChange = { key: string; from: unknown; to: unknown };
export type PaymentSettingsVersion = { version: number; at: string; actorName: string | null; reason: string; changes: PaymentSettingsChange[] };

function valueText(key: string, value: unknown, t: TranslateFn, locale: Locale): string {
  if (typeof value !== "number") return t(`marketplacePayments.choices.${key.endsWith("_bearer") ? "bearer" : key}.${String(value)}`);
  if (key.endsWith("_percent")) return formatNumber(value / 100, locale, { style: "percent", maximumFractionDigits: 2 });
  if (key.endsWith("_egp")) return formatMoney(value, locale);
  return key.endsWith("_days") ? `${formatNumber(value, locale)} ${t("marketplacePayments.units.days")}` : formatNumber(value, locale);
}

/** Every saved version: what changed, why, who and when. */
export function PaymentSettingsHistory({ items, locale }: { items: PaymentSettingsVersion[]; locale: Locale }) {
  const t = createTranslator(locale);
  return (
    <section className="flex flex-col gap-sm" data-testid="payment-settings-history">
      <SectionTitle>{t("marketplacePayments.history.title")}</SectionTitle>
      <Card pad="sm">
        <ul className="flex flex-col divide-y">
          {items.map((item) => (
            <li key={item.version} className="flex flex-col gap-1 py-sm first:pt-0 last:pb-0">
              {item.version === 1 ? <p className="text-body font-medium text-fg">{t("marketplacePayments.history.first")}</p> : null}
              {item.changes
                .filter((change) => change.key in PAYMENT_SETTINGS_START)
                .map((change) => (
                  <p key={change.key} className="text-body font-medium text-fg">
                    {t("marketplacePayments.history.change", {
                      field: t(`marketplacePayments.fields.${change.key}`),
                      from: valueText(change.key, change.from, t, locale),
                      to: valueText(change.key, change.to, t, locale),
                    })}
                  </p>
                ))}
              <p dir="auto" className="break-words text-start text-body text-fg-secondary">
                {item.version === 1 ? t("marketplacePayments.history.firstReason") : item.reason}
              </p>
              <p className="text-label text-fg-muted">
                {item.version === 1 ? null : <>{t("marketplacePayments.history.by", { who: item.actorName ?? t("marketplacePayments.history.unknown") })} </>}
                <time dateTime={item.at}>{formatAdminDateTime(item.at, locale)}</time>
              </p>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}
