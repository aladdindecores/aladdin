import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createTranslator } from "@/lib/i18n/translate";
import { getPageContext } from "@/server/queries/page-context";
import { getQuotation, getQuotationDisplay, listQuotationItems } from "@/server/queries/commerce";
import { cairoToday, quotationReference } from "@/features/commerce/constants";
import { QuotationPrint } from "@/features/commerce/quotation-print";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ quotationId: string }> };

/** One read per request, shared by the title and the page. */
const readDisplay = cache(getQuotationDisplay);

/** The browser offers the page title as the name of the PDF file. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const ctx = await getPageContext();
  if (!ctx) return {};
  const { quotationId } = await params;
  const display = await readDisplay(ctx.supabase, quotationId);
  if (!display) return {};
  const name = `${createTranslator(ctx.locale)("commerce.quotation.printTitle")} ${quotationReference(quotationId)}`;
  return { title: { absolute: display.supplier_name ? `${name} - ${display.supplier_name}` : name } };
}

/** The printable sheet of a sent quotation, for both sides. RLS decides who reads it. A draft is not an offer yet, so it has no sheet. */
export default async function QuotationPrintPage({ params }: Props) {
  const ctx = await getPageContext();
  if (!ctx) return null;
  const { supabase, locale } = ctx;
  const { quotationId } = await params;
  const [quotation, display, items] = await Promise.all([
    getQuotation(supabase, quotationId),
    readDisplay(supabase, quotationId),
    listQuotationItems(supabase, quotationId),
  ]);
  if (!quotation || !display || quotation.status === "draft") notFound();
  return (
    <QuotationPrint
      quotation={quotation}
      items={items}
      supplierName={display.supplier_name ?? "—"}
      requesterName={display.requester_name ?? "—"}
      rfqTitle={display.rfq_title ?? "—"}
      today={cairoToday()}
      locale={locale}
    />
  );
}
