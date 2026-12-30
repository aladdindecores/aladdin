import { notFound } from "next/navigation";
import { getPageContext } from "@/server/queries/page-context";
import { getMessages } from "@/lib/i18n/translate";
import {
  getRfq,
  listRfqItems, localizeRfqItemNames,
  getRfqDisplay,
  listRequestableProducts,
  getLiveQuotationForRfq,
  listSentQuotationsForRfq,
} from "@/server/queries/commerce";
import { BackLink, FlashSuccess } from "@/features/sales/page-parts";
import { cairoToday } from "@/features/commerce/constants";
import { RfqDetail } from "@/features/commerce/rfq-detail";
import { RecordViewMarker } from "@/features/showroom-shell/record-view";
import { moduleBase } from "@/lib/workspace/module-base";

export const dynamic = "force-dynamic";

export default async function RfqDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ rfqId: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  const b2b = await moduleBase();
  const ctx = await getPageContext();
  if (!ctx) return null;
  const { supabase, org, locale } = ctx;
  const m = getMessages(locale);
  const { rfqId } = await params;
  const sp = await searchParams;

  const [rfq, display, items] = await Promise.all([
    getRfq(supabase, rfqId),
    getRfqDisplay(supabase, rfqId),
    listRfqItems(supabase, rfqId),
  ]);
  if (!rfq || !display) notFound();

  const isRequester = org.organizationId === rfq.requester_org_id;
  const isSupplier = org.organizationId === rfq.supplier_org_id;
  const canRfq = org.capabilities.includes("rfq.create") || org.capabilities.includes("org.manage");
  const canRespond =
    org.capabilities.includes("rfq.respond") ||
    org.capabilities.includes("quote.submit") ||
    org.capabilities.includes("org.manage");

  // The supplier's published products, offered to the requester when adding lines
  // to a draft RFQ (all items must be the same supplier's published products).
  const supplierProducts =
    isRequester && rfq.status === "draft"
      ? await listRequestableProducts(supabase, org.organizationId, rfq.supplier_org_id, locale)
      : [];

  const [live, receivedQuotations] = await Promise.all([
    isSupplier ? getLiveQuotationForRfq(supabase, rfqId) : null,
    isRequester && rfq.status !== "draft" ? listSentQuotationsForRfq(supabase, rfqId) : [],
  ]);

  // The list this record sits in for this organization.
  const view = isSupplier ? "received" : "sent";

  return (
    <div className="pb-16 tablet:pb-0">
      <RecordViewMarker view={view} />
      <BackLink href={`${b2b}/rfqs?view=${view}`}>{isSupplier ? m.supply.demand.title : m.commerce.rfq.title}</BackLink>
      {/* `?created=1` stays in the URL after sending, so the draft instructions also need the draft status. */}
      {sp.created && rfq.status === "draft" ? <FlashSuccess messageKey="commerce.flash.rfqCreated" /> : null}
      <RfqDetail
        rfq={rfq}
        requesterName={display.requester_name ?? "—"}
        supplierName={display.supplier_name ?? "—"}
        items={await localizeRfqItemNames(supabase, org.organizationId, items, locale)}
        role={{ isRequester, isSupplier, canRfq, canRespond }}
        supplierProducts={supplierProducts}
        liveQuotation={live ? { id: live.id, status: live.status } : null}
        receivedQuotations={receivedQuotations}
        today={cairoToday()}
        locale={locale}
      />
    </div>
  );
}
