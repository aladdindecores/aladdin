import { notFound } from "next/navigation";
import { getPageContext } from "@/server/queries/page-context";
import { getMessages } from "@/lib/i18n/translate";
import {
  getQuotation,
  getQuotationDisplay,
  listQuotationItems,
} from "@/server/queries/commerce";
import { getOrderForQuotation } from "@/server/queries/execution";
import { BackLink, FlashSuccess } from "@/features/sales/page-parts";
import { QuotationDetail } from "@/features/commerce/quotation-detail";
import { cairoToday } from "@/features/commerce/constants";
import { RecordViewMarker } from "@/features/showroom-shell/record-view";
import { moduleBase } from "@/lib/workspace/module-base";

export const dynamic = "force-dynamic";

export default async function QuotationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ quotationId: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  const b2b = await moduleBase();
  const ctx = await getPageContext();
  if (!ctx) return null;
  const { supabase, org, locale } = ctx;
  const m = getMessages(locale);
  const { quotationId } = await params;
  const sp = await searchParams;

  const [quotation, display, items] = await Promise.all([
    getQuotation(supabase, quotationId),
    getQuotationDisplay(supabase, quotationId),
    listQuotationItems(supabase, quotationId),
  ]);
  if (!quotation || !display) notFound();

  // If this quotation was accepted, an order may already exist (drives the CTA).
  const order = quotation.status === "accepted" ? await getOrderForQuotation(supabase, quotationId) : null;

  const isSupplier = org.organizationId === quotation.supplier_org_id;
  const isRequester = org.organizationId === quotation.requester_org_id;
  const canRespond =
    org.capabilities.includes("rfq.respond") ||
    org.capabilities.includes("quote.submit") ||
    org.capabilities.includes("org.manage");
  const canDecide = org.capabilities.includes("quote.decide") || org.capabilities.includes("org.manage");
  const canCreateOrder = org.capabilities.includes("order.create") || org.capabilities.includes("org.manage");

  // The list this record sits in for this organization.
  const view = isSupplier ? "sent" : "received";

  return (
    <div className="pb-16 tablet:pb-0">
      <RecordViewMarker view={view} />
      <BackLink href={`${b2b}/quotations?view=${view}`}>{isSupplier ? m.supply.quotations.title : m.commerce.quotation.title}</BackLink>
      {sp.created && quotation.status === "draft" ? <FlashSuccess messageKey="commerce.flash.quotationCreated" /> : null}
      <QuotationDetail
        quotation={quotation}
        items={items}
        supplierName={display.supplier_name ?? "—"}
        requesterName={display.requester_name ?? "—"}
        rfqTitle={display.rfq_title ?? "—"}
        rfqId={quotation.rfq_id}
        role={{ isSupplier, canRespond, isRequester, canDecide, canCreateOrder }}
        orderId={order?.id ?? null}
        today={cairoToday()}
        locale={locale}
      />
    </div>
  );
}
