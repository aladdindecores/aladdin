import Page from "@/app/(workspace)/b2b/material-requests/[requestId]/page";

export const dynamic = "force-dynamic";

/** The Supplier module (ADR-0045). The page itself is shared with the other business accounts until their own modules exist. */
export default Page;
