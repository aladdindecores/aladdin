import type { Locale } from "@/lib/i18n/locales";
import { createTranslator, type TranslateFn } from "@/lib/i18n/translate";
import { ACCOUNT_LIMITS, PAYMENT_SETTINGS_START } from "@/lib/marketplace/payment-settings";
import { formatMoney, formatNumber } from "@/lib/ui/format";
import { SettingsHistory } from "./settings-parts";

export type PaymentSettingsChange = { key: string; from: unknown; to: unknown };
export type PaymentSettingsVersion = { version: number; at: string; actorName: string | null; reason: string; changes: PaymentSettingsChange[] };

function valueText(key: string, value: unknown, t: TranslateFn, locale: Locale): string {
  if (key in ACCOUNT_LIMITS) return value ? String(value) : t("marketplacePayments.history.notWritten");
  if (typeof value !== "number") return t(`marketplacePayments.choices.${key.endsWith("_bearer") ? "bearer" : key}.${String(value)}`);
  if (key.endsWith("_percent")) return formatNumber(value / 100, locale, { style: "percent", maximumFractionDigits: 2 });
  if (key.endsWith("_egp")) return formatMoney(value, locale);
  return key.endsWith("_days") ? `${formatNumber(value, locale)} ${t("marketplacePayments.units.days")}` : formatNumber(value, locale);
}

/** The saved versions of the payment settings, in words. */
export function PaymentSettingsHistory({ items, locale }: { items: PaymentSettingsVersion[]; locale: Locale }) {
  const t = createTranslator(locale);
  return (
    <SettingsHistory
      testId="payment-settings-history"
      items={items.map(({ changes, ...item }) => ({
        ...item,
        lines: changes
          // the account keys appear, empty, with the first save after they were added: nothing changed
          .filter((change) => change.key in PAYMENT_SETTINGS_START && Boolean(change.from || change.to || !(change.key in ACCOUNT_LIMITS)))
          .map((change) =>
            t("marketplacePayments.history.change", {
              field: t(`marketplacePayments.fields.${change.key}`),
              from: valueText(change.key, change.from, t, locale),
              to: valueText(change.key, change.to, t, locale),
            }),
          ),
      }))}
    />
  );
}
