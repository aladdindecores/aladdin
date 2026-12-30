"use client";

import { useI18n } from "@/lib/i18n/context";
import type { Locale } from "@/lib/i18n/locales";
import { formatMoney, formatQuantity } from "@/features/commerce/constants";
import { StoredTotalRows } from "@/features/commerce/terms-summary";
import type { QuotationItemRow, QuotationRow } from "@/server/queries/commerce";

/** The priced lines and the total as they stand, on the quotation page and on its printed sheet. */
export function QuotationLines({
  items,
  quotation,
  locale,
}: {
  items: QuotationItemRow[];
  quotation: QuotationRow;
  locale: Locale;
}) {
  const { t } = useI18n();
  return (
    <div className="mt-md overflow-x-auto print:overflow-visible">
      <table className="w-full min-w-[32rem] print:min-w-0 border-collapse text-body">
        <thead>
          <tr className="border-b text-label text-fg-muted">
            <th className="px-2 py-2 text-start font-medium">{t("commerce.fields.name")}</th>
            <th className="px-2 py-2 text-end font-medium">{t("commerce.rfq.quantity")}</th>
            <th className="px-2 py-2 text-end font-medium">{t("commerce.quotation.unitPrice")}</th>
            <th className="px-2 py-2 text-end font-medium">{t("commerce.quotation.lineTotal")}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it) => (
            <tr key={it.id} className="break-inside-avoid border-b last:border-0">
              <td className="px-2 py-2.5 font-medium text-fg">{it.product_name}</td>
              <td className="px-2 py-2.5 text-end tabular-nums">
                <bdi dir="ltr">
                  {formatQuantity(it.quantity, locale)} {t(`commerce.units.${it.unit}`)}
                </bdi>
              </td>
              <td className="px-2 py-2.5 text-end tabular-nums"><bdi dir="ltr">{formatMoney(it.unit_price, locale)}</bdi></td>
              <td className="px-2 py-2.5 text-end font-medium tabular-nums">
                <bdi dir="ltr">
                  {formatMoney(it.line_total, locale)}
                </bdi>
              </td>
            </tr>
          ))}
        </tbody>
        <StoredTotalRows terms={quotation} totalLabel={t("commerce.quotation.total")} locale={locale} />
      </table>
    </div>
  );
}
