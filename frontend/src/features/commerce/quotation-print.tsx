"use client";

import { useI18n } from "@/lib/i18n/context";
import type { Locale } from "@/lib/i18n/locales";
import { Field } from "@/components/ui/primitives";
import { Button, ButtonLink } from "@/components/ui/controls";
import { useNavBase } from "@/components/layout/workspace-nav";
import { QuotationStatusBadge } from "@/features/commerce/badges";
import { isQuotationExpired, quotationReference } from "@/features/commerce/constants";
import { QuotationLines } from "@/features/commerce/quotation-lines";
import { TermsSummary } from "@/features/commerce/terms-summary";
import { formatDate } from "@/lib/ui/format";
import type { QuotationItemRow, QuotationRow } from "@/server/queries/commerce";

/**
 * A sent quotation as one sheet of paper. The browser prints it or saves it as a PDF, so Arabic keeps its shaping, its
 * direction and selectable text. `data-print-sheet` leaves the rest of the page off the paper (globals.css), and
 * `data-light-surface` keeps the ink dark when the reader uses the dark theme.
 */
export function QuotationPrint({
  quotation,
  items,
  supplierName,
  requesterName,
  rfqTitle,
  today,
  locale,
}: {
  quotation: QuotationRow;
  items: QuotationItemRow[];
  supplierName: string;
  requesterName: string;
  rfqTitle: string;
  /** Today in Egypt (YYYY-MM-DD), from the server. */
  today: string;
  locale: Locale;
}) {
  const { t } = useI18n();
  const base = useNavBase();
  const reference = quotationReference(quotation.id);
  const title = t("commerce.quotation.printTitle");

  return (
    <div data-light-surface className="flex flex-col gap-md py-md print:block print:py-0">
      <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-sm print:hidden">
        <ButtonLink href={`${base}/quotations/${quotation.id}`} variant="outline">{t("commerce.quotation.printBack")}</ButtonLink>
        <Button onClick={() => window.print()}>{t("commerce.quotation.print")}</Button>
        <p className="w-full text-label text-fg-muted">{t("commerce.quotation.printHint")}</p>
      </div>
      <article
        data-print-sheet
        aria-labelledby="quotation-print-title"
        className="mx-auto w-full min-w-0 max-w-3xl rounded-md border bg-surface p-lg print:max-w-none print:rounded-none print:border-0 print:p-0"
      >
        <header className="flex flex-wrap items-start justify-between gap-md border-b pb-md">
          <div>
            <h1 id="quotation-print-title" className="text-headline text-fg">{title}</h1>
            <p className="mt-0.5 text-body text-fg-secondary"><bdi dir="ltr">{reference}</bdi></p>
          </div>
          <QuotationStatusBadge status={quotation.status} expired={isQuotationExpired(quotation, today)} />
        </header>
        <dl className="mt-md grid grid-cols-2 gap-md">
          <Field label={t("commerce.rfq.supplier")}>{supplierName}</Field>
          <Field label={t("commerce.rfq.requester")}>{requesterName}</Field>
          <Field label={t("commerce.quotation.submittedAt")}>{formatDate(quotation.submitted_at, locale)}</Field>
          <Field label={t("commerce.quotation.validity")}>
            {quotation.validity_date ? formatDate(quotation.validity_date, locale) : t("commerce.terms.notStated")}
          </Field>
          <div className="col-span-2">
            <Field label={t("commerce.quotation.printRequest")}>{rfqTitle}</Field>
          </div>
        </dl>
        <QuotationLines items={items} quotation={quotation} locale={locale} />
        <TermsSummary terms={quotation} />
        {quotation.note ? (
          <div className="mt-md border-t pt-md">
            <p className="text-label text-fg-muted">{t("commerce.quotation.note")}</p>
            <p className="mt-0.5 whitespace-pre-wrap break-words text-body text-fg">{quotation.note}</p>
          </div>
        ) : null}
        <p className="mt-lg border-t pt-sm text-label text-fg-muted">{t("commerce.quotation.printNotInvoice")}</p>
      </article>
    </div>
  );
}
