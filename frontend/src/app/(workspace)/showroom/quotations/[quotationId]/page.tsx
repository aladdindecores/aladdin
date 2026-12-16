import Page from "@/app/(workspace)/_shared/quotations/[quotationId]/page";

export const dynamic = "force-dynamic";

/** A Showroom opens this module on its own /showroom address; the page itself is shared with the other business accounts until their own modules exist (ADR-0045). */
export default Page;
