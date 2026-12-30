import Page, { generateMetadata } from "@/app/(workspace)/_shared/quotations/[quotationId]/print/page";

export const dynamic = "force-dynamic";

/** The page itself is shared by the business account modules (ADR-0045). */
export { generateMetadata };
export default Page;
