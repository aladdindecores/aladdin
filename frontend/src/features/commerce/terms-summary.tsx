"use client";

import { useI18n } from "@/lib/i18n/context";
import type { Locale } from "@/lib/i18n/locales";
import { Field } from "@/components/ui/primitives";
import { formatMoney } from "@/features/commerce/constants";
import type { CommercialTerms } from "@/features/commerce/quotation-terms";

/** The steps from the goods to the total, as table footer rows. Only what changes the total gets a row. */
export function TotalRows({
  subtotal,
  discount,
  discountPercent,
  transport,
  tax,
  taxRate,
  total,
  totalLabel,
  locale,
}: {
  subtotal: number;
  discount: number;
  discountPercent?: number | null;
  transport: number;
  tax: number;
  taxRate?: number | null;
  total: number;
  totalLabel: string;
  locale: Locale;
}) {
  const { t } = useI18n();
  const steps: [string, number][] = [];
  if (discount > 0)
    steps.push([discountPercent ? t("commerce.terms.discountPercentRow", { percent: discountPercent }) : t("commerce.terms.discount"), -discount]);
  if (transport > 0) steps.push([t("commerce.terms.transport"), transport]);
  if (tax > 0) steps.push([t("commerce.terms.taxRow", { rate: taxRate ?? 0 }), tax]);
  if (steps.length > 0) steps.unshift([t("commerce.terms.subtotal"), subtotal]);
  return (
    // On paper a table footer repeats on every sheet; the total belongs to the last one only.
    <tfoot className="print:table-row-group">
      {steps.map(([label, amount], i) => (
        <tr key={label} className={i === 0 ? "border-t-2" : undefined}>
          <td colSpan={3} className="px-2 py-1.5 text-end text-label text-fg-muted">{label}</td>
          <td className="px-2 py-1.5 text-end tabular-nums text-fg-secondary"><bdi dir="ltr">{formatMoney(amount, locale)}</bdi></td>
        </tr>
      ))}
      <tr className={steps.length > 0 ? "border-t" : "border-t-2"}>
        <td colSpan={3} className="px-2 py-2.5 text-end text-label text-fg-muted">{totalLabel}</td>
        <td className="px-2 py-2.5 text-end text-title font-semibold tabular-nums text-fg"><bdi dir="ltr">{formatMoney(total, locale)}</bdi></td>
      </tr>
    </tfoot>
  );
}

/** The stored totals of a quotation or an order. */
export function StoredTotalRows({ terms, totalLabel, locale }: { terms: CommercialTerms; totalLabel: string; locale: Locale }) {
  return (
    <TotalRows
      subtotal={terms.subtotal}
      discount={terms.discount_amount}
      discountPercent={terms.discount_type === "percent" ? terms.discount_value : null}
      transport={terms.transport_amount ?? 0}
      tax={terms.tax_amount}
      taxRate={terms.tax_rate}
      total={terms.total}
      totalLabel={totalLabel}
      locale={locale}
    />
  );
}

/** Tax, transport and payment in words. What the supplier left open is said to be open. */
export function TermsSummary({ terms }: { terms: CommercialTerms }) {
  const { t } = useI18n();
  const open = t("commerce.terms.notStated");
  const tax =
    terms.tax_mode === "added"
      ? t(terms.tax_on_transport ? "commerce.terms.taxAddedAll" : "commerce.terms.taxAddedGoods", { rate: terms.tax_rate ?? 0 })
      : terms.tax_mode ? t(`commerce.terms.taxModes.${terms.tax_mode}`) : open;
  const transport =
    terms.transport_amount === null ? open : t(terms.transport_amount > 0 ? "commerce.terms.transportInTotal" : "commerce.terms.transportFree");
  const payment = !terms.payment_terms
    ? open
    : terms.payment_terms === "advance_balance"
      ? t("commerce.terms.paymentAdvance", { percent: terms.payment_advance_percent ?? 0 })
      : terms.payment_terms === "credit"
        ? t("commerce.terms.paymentCredit", { days: terms.payment_credit_days ?? 0 })
        : t(`commerce.terms.payments.${terms.payment_terms}`);
  return (
    <div className="mt-md border-t pt-md">
      <dl className="grid gap-md tablet:grid-cols-3 print:grid-cols-3">
        <Field label={t("commerce.terms.tax")}>{tax}</Field>
        <Field label={t("commerce.terms.transport")}>{transport}</Field>
        <Field label={t("commerce.terms.payment")}>{payment}</Field>
      </dl>
      {terms.payment_note ? (
        <div className="mt-md">
          <p className="text-label text-fg-muted">{t("commerce.terms.paymentNote")}</p>
          <p className="mt-0.5 whitespace-pre-wrap break-words text-body text-fg">{terms.payment_note}</p>
        </div>
      ) : null}
    </div>
  );
}
