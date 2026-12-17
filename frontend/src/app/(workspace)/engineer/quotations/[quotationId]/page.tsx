import Page from "@/app/(workspace)/_shared/quotations/[quotationId]/page";

export const dynamic = "force-dynamic";

/** The Engineer module (ADR-0045). The page itself is shared with the other business accounts until their own modules exist. */
export default Page;
